/** GameSim: owns state, RNG and event bus; drives the MORNING -> NIGHT -> (RENT_CHECK) day cycle. */
import { EventBus } from '../core/events';
import { canTransition, type Phase } from '../core/phases';
import { Rng } from '../core/rng';
import { BALANCE } from './balance';
import { BAR_TIERS, DISTRICT_SLOTS, STARTER_SLOT_ID, daysUntilRent, isRentDay, weeklyRentFor } from './district';
import type { GameEvents } from './events';
import { awardMilestone } from './milestones';
import * as morning from './morning';
import { beginNight, closeNight, serveCustomer, stepNight, type ServeOutcome } from './night';
import { generateCandidatePool } from './staff';
import { createInitialState, fail, ok, type ActionResult, type GameState, type NightReport, type RentReport, type SimContext } from './state';

export class GameSim implements SimContext {
  state: GameState;
  rng: Rng;
  readonly bus = new EventBus<GameEvents>();

  constructor(seed = 20261212) {
    this.state = createInitialState(seed);
    this.rng = new Rng(seed);
  }

  // ------------------------------------------------------------ lifecycle

  /** Reset everything to the TITLE screen with a new seed. Event listeners are kept. */
  reset(seed = this.state.seed): void {
    const from = this.state.phase;
    this.state = createInitialState(seed);
    this.rng = new Rng(seed);
    if (from !== 'TITLE') this.bus.emit('phaseChanged', { from, to: 'TITLE', day: 0 });
  }

  /** TITLE -> MORNING of Day 1 with the starter tiny bar. Shelves start empty: the player buys the first stock. */
  startGame(barName?: string): ActionResult {
    if (this.state.phase !== 'TITLE') return fail(`startGame only from TITLE (phase is ${this.state.phase})`);
    this.state.day = 1;
    morning.openBar(this, STARTER_SLOT_ID, barName);
    this.refreshCandidates();
    this.setPhase('MORNING');
    awardMilestone(this, 'opening');
    return ok();
  }

  private setPhase(to: Phase): void {
    const from = this.state.phase;
    if (from === to) return;
    if (!canTransition(from, to)) throw new Error(`Illegal phase transition ${from} -> ${to}`);
    this.state.phase = to;
    this.bus.emit('phaseChanged', { from, to, day: this.state.day });
  }

  private refreshCandidates(): void {
    // Hired staff keep their faces; new candidates never duplicate one already on the roster.
    this.state.candidates = generateCandidatePool(this.rng, () => `staff-${this.state.nextStaffId++}`, undefined, Object.values(this.state.roster));
  }

  private beginMorning(): void {
    this.state.day += 1;
    // A fresh hiring pool arrives at the start of each rent week.
    if (this.state.day % BALANCE.rentPeriodDays === 1) this.refreshCandidates();
    this.setPhase('MORNING');
  }

  // ------------------------------------------------------------ morning actions

  buyBar(slotId: string, name?: string) {
    return morning.buyBar(this, slotId, name);
  }
  renameBar(barId: string, name: string) {
    return morning.renameBar(this, barId, name);
  }
  restock(barId: string, itemId: string, qty: number) {
    return morning.restock(this, barId, itemId, qty);
  }
  hireStaff(candidateId: string) {
    return morning.hireStaff(this, candidateId);
  }
  fireStaff(staffId: string) {
    return morning.fireStaff(this, staffId);
  }
  assignStaff(barId: string, staffId: string) {
    return morning.assignStaff(this, barId, staffId);
  }
  unassignStaff(staffId: string) {
    return morning.unassignStaff(this, staffId);
  }
  setPlayerBar(barId: string) {
    return morning.setPlayerBar(this, barId);
  }
  buyKaraoke(barId: string) {
    return morning.buyKaraoke(this, barId);
  }

  // ------------------------------------------------------------ night

  startNight(): ActionResult {
    if (this.state.phase !== 'MORNING') return fail(`startNight only from MORNING (phase is ${this.state.phase})`);
    if (this.state.barOrder.length === 0) return fail('You need at least one bar');
    beginNight(this);
    this.setPhase('NIGHT');
    return ok();
  }

  setActiveBar(barId: string): ActionResult {
    if (!this.state.bars[barId]) return fail(`You don't own bar "${barId}"`);
    if (this.state.phase === 'NIGHT' && barId !== this.state.playerBarId) return fail('You can only work your own bar during the night');
    this.state.activeBarId = barId;
    return ok();
  }

  serveCustomer(barId: string, customerId: string, drinkId: string, snackId?: string | null, karaoke = false): ActionResult<ServeOutcome> {
    return serveCustomer(this, barId, customerId, drinkId, snackId ?? null, karaoke, 'player');
  }

  /** Real-time update from the render loop. Ends the night automatically when the clock runs out. */
  update(dt: number): void {
    if (this.state.phase !== 'NIGHT') return;
    const clamped = Math.min(Math.max(dt, 0), 0.1);
    if (stepNight(this, clamped)) this.endNight();
  }

  /** Deterministic fixed-step advance for tests. Returns simulated seconds actually advanced. */
  tick(seconds: number): number {
    const step = BALANCE.fixedStepSec;
    let advanced = 0;
    while (advanced + 1e-9 < seconds && this.state.phase === 'NIGHT') {
      const dt = Math.min(step, seconds - advanced);
      advanced += dt;
      if (stepNight(this, dt)) {
        this.endNight();
        break;
      }
    }
    return advanced;
  }

  /** NIGHT -> MORNING (next day), or -> RENT_CHECK / VICTORY / GAME_OVER on rent day. */
  endNight(): ActionResult<{ report: NightReport; rent: RentReport | null }> {
    if (this.state.phase !== 'NIGHT') return fail(`endNight only from NIGHT (phase is ${this.state.phase})`);
    const report = closeNight(this);
    this.state.lastNightReport = report;
    this.bus.emit('nightEnded', { report });

    if (!isRentDay(this.state.day)) {
      this.beginMorning();
      return ok({ report, rent: null });
    }
    const rent = this.chargeRent();
    return ok({ report, rent });
  }

  private chargeRent(): RentReport {
    const s = this.state;
    const amount = this.totalWeeklyRent();
    const cashBefore = s.cash;
    s.cash -= amount;
    const ownsAll = s.barOrder.length === DISTRICT_SLOTS.length;
    const heldFullWeek = s.fullOwnershipDay !== null && s.day - s.fullOwnershipDay + 1 >= BALANCE.rentPeriodDays;
    const outcome: RentReport['outcome'] = s.cash < 0 ? 'bankrupt' : ownsAll && heldFullWeek ? 'victory' : 'paid';
    const report: RentReport = { day: s.day, amount, cashBefore, cashAfter: s.cash, outcome };
    s.lastRentReport = report;
    this.bus.emit('rentPaid', { report });

    if (outcome === 'bankrupt') {
      this.setPhase('GAME_OVER');
      this.bus.emit('gameOver', { day: s.day, cash: s.cash });
    } else if (outcome === 'victory') {
      this.setPhase('VICTORY');
      this.bus.emit('victory', { day: s.day, cash: s.cash });
    } else {
      this.setPhase('RENT_CHECK');
    }
    return report;
  }

  /** RENT_CHECK -> MORNING of the next day. */
  continueAfterRent(): ActionResult {
    if (this.state.phase !== 'RENT_CHECK') return fail(`continueAfterRent only from RENT_CHECK (phase is ${this.state.phase})`);
    this.beginMorning();
    return ok();
  }

  // ------------------------------------------------------------ derived

  totalWeeklyRent(): number {
    return weeklyRentFor(this.state.barOrder.map((id) => this.state.bars[id].tier));
  }

  daysUntilRent(): number {
    return daysUntilRent(Math.max(this.state.day, 1));
  }

  /** Projected wages for tonight given current assignments. */
  projectedNightlyWages(): number {
    let total = 0;
    for (const staff of Object.values(this.state.roster)) if (staff.assignedBarId && staff.assignedBarId !== this.state.playerBarId) total += staff.nightlyWage;
    return total;
  }

  score(): number {
    return this.state.lifetimeEarnings;
  }

  slotPrice(slotId: string): number | null {
    const slot = DISTRICT_SLOTS.find((s) => s.id === slotId);
    return slot ? BAR_TIERS[slot.tier].purchasePrice : null;
  }
}

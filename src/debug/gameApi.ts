/** Deterministic `window.__GAME__` hooks for Playwright. All return values are JSON-safe copies. */
import { ARCHETYPES, ITEMS } from '../sim/catalog';
import { BAR_TIERS, DISTRICT_SLOTS } from '../sim/district';
import type { GameSim } from '../sim/game';
import { STAFF_LEVELS, hireFee } from '../sim/staff';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export interface GameApiOptions {
  /** Pause/resume real-time night ticking from the render loop (tests drive time with tick()). */
  setRealtime(enabled: boolean): void;
  isRealtime(): boolean;
}

export function createGameApi(sim: GameSim, options: GameApiOptions) {
  const s = () => sim.state;

  const api = {
    getState() {
      const st = s();
      return clone({
        phase: st.phase,
        day: st.day,
        daysUntilRent: sim.daysUntilRent(),
        cash: st.cash,
        totalWeeklyRent: sim.totalWeeklyRent(),
        ownedBars: st.barOrder.map((id) => {
          const bar = st.bars[id];
          const tier = BAR_TIERS[bar.tier];
          return { ...bar, tierName: tier.name, seats: tier.seats, staffSlots: tier.staffSlots, weeklyRent: tier.weeklyRent };
        }),
        activeBarId: st.activeBarId,
        playerBarId: st.playerBarId,
        score: sim.score(),
        combo: st.combo,
        bestCombo: st.bestCombo,
        fever: st.fever,
        projectedNightlyWages: sim.projectedNightlyWages(),
        night: st.night
          ? {
              timeRemaining: st.night.timeRemaining,
              elapsed: st.night.elapsed,
              customerCount: st.night.customers.length,
              feverCount: st.night.feverCount,
              karaokeBusy: st.night.karaokeBusy,
              closedBars: Object.keys(st.night.stats).filter((id) => st.night?.stats[id].closed),
            }
          : null,
        milestones: st.milestones,
        fullOwnershipDay: st.fullOwnershipDay,
        lastNightReport: st.lastNightReport,
        lastRentReport: st.lastRentReport,
        realtime: options.isRealtime(),
      });
    },

    // -------- lifecycle
    newGame(seed?: number) {
      sim.reset(seed ?? s().seed);
      return clone(sim.startGame());
    },
    reset(seed?: number) {
      sim.reset(seed ?? s().seed);
      return { ok: true };
    },
    startGame(barName?: string) {
      return clone(sim.startGame(barName));
    },

    // -------- morning
    buyBar: (slotId: string, name?: string) => clone(sim.buyBar(slotId, name)),
    renameBar: (barId: string, name: string) => clone(sim.renameBar(barId, name)),
    restock: (barId: string, itemId: string, qty: number) => clone(sim.restock(barId, itemId, qty)),
    hireStaff: (candidateId: string) => clone(sim.hireStaff(candidateId)),
    fireStaff: (staffId: string) => clone(sim.fireStaff(staffId)),
    assignStaff: (barId: string, staffId: string) => clone(sim.assignStaff(barId, staffId)),
    unassignStaff: (staffId: string) => clone(sim.unassignStaff(staffId)),
    /** Pick the bar the player works alone tonight. */
    setPlayerBar: (barId: string) => clone(sim.setPlayerBar(barId)),
    buyKaraoke: (barId: string) => clone(sim.buyKaraoke(barId)),
    listSlots: () =>
      clone(
        DISTRICT_SLOTS.map((slot) => ({
          ...slot,
          owned: Boolean(s().bars[slot.id]),
          price: BAR_TIERS[slot.tier].purchasePrice,
          weeklyRent: BAR_TIERS[slot.tier].weeklyRent,
        })),
      ),
    listCandidates: () => clone(s().candidates.map((c) => ({ ...c, hireFee: hireFee(c) }))),
    listRoster: () => clone(Object.values(s().roster)),
    getCatalog: () => clone({ items: ITEMS, archetypes: ARCHETYPES, barTiers: BAR_TIERS, staffLevels: STAFF_LEVELS }),

    // -------- night
    startNight: () => clone(sim.startNight()),
    endNight: () => clone(sim.endNight()),
    continueAfterRent: () => clone(sim.continueAfterRent()),
    setActiveBar: (barId: string) => clone(sim.setActiveBar(barId)),
    getCustomers: (barId?: string) => clone((s().night?.customers ?? []).filter((c) => !barId || c.barId === barId)),
    serveCustomer: (barId: string, customerId: string, drinkId: string, snackId?: string | null, karaoke?: boolean) =>
      clone(sim.serveCustomer(barId, customerId, drinkId, snackId ?? null, karaoke ?? false)),
    /** Advance simulated night time by fixed steps (deterministic). */
    tick: (seconds: number) => sim.tick(seconds),
    setRealtime: (enabled: boolean) => {
      options.setRealtime(enabled);
      return { ok: true };
    },
    /** Test-only: overwrite savings to reach late-game states quickly. */
    setCash: (amount: number) => {
      if (!Number.isFinite(amount)) return { ok: false, error: 'amount must be finite' };
      s().cash = Math.round(amount);
      return { ok: true };
    },
    /** Full raw state snapshot (deep copy). */
    snapshot: () => clone(s()),
  };

  return api;
}

export type GameApi = ReturnType<typeof createGameApi>;

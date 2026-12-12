/** Night shift: walk-ins, patience, click-serving, staff auto-serve, Rainbow Fever. Pure logic. */
import { BALANCE } from './balance';
import { ARCHETYPES, ARCHETYPE_IDS, ITEMS, isItemId, type Archetype, type ArchetypeId, type ItemId } from './catalog';
import { BAR_TIERS, canStock } from './district';
import type { FailReason, ServeActor } from './events';
import {
  emptyBarStats,
  fail,
  ok,
  type ActionResult,
  type BarState,
  type Customer,
  type CustomerOrder,
  type NightReport,
  type NightState,
  type SimContext,
} from './state';
import type { StaffMember } from './staff';

export interface ServeOutcome {
  outcome: 'served' | 'wrong_order' | 'out_of_stock';
  revenue: number;
  tip: number;
  combo: number;
  fever: boolean;
}

// ---------------------------------------------------------------- setup

export function beginNight(ctx: SimContext): void {
  const { state, rng } = ctx;
  const night: NightState = {
    durationSec: BALANCE.nightDurationSec,
    timeRemaining: BALANCE.nightDurationSec,
    elapsed: 0,
    customers: [],
    spawnTimers: {},
    staffTimers: {},
    stats: {},
    feverCount: 0,
  };
  for (const barId of state.barOrder) {
    night.spawnTimers[barId] = rng.range(0.6, 1.6);
    night.stats[barId] = emptyBarStats();
    for (const staffId of state.bars[barId].staffIds) {
      const staff = state.roster[staffId];
      if (staff) night.staffTimers[staffId] = staff.serveIntervalSec * rng.range(0.5, 1);
    }
  }
  state.night = night;
  state.combo = 0;
  state.bestCombo = 0;
  state.fever = { active: false, remaining: 0, streak: 0 };
  if (!state.activeBarId || !state.bars[state.activeBarId]) state.activeBarId = state.barOrder[0] ?? null;
}

// ---------------------------------------------------------------- helpers

function barStaff(ctx: SimContext, bar: BarState): StaffMember[] {
  const out: StaffMember[] = [];
  for (const id of bar.staffIds) {
    const s = ctx.state.roster[id];
    if (s) out.push(s);
  }
  return out;
}

function customersAt(night: NightState, barId: string): Customer[] {
  return night.customers.filter((c) => c.barId === barId);
}

function removeCustomer(night: NightState, customerId: string): void {
  const index = night.customers.findIndex((c) => c.id === customerId);
  if (index >= 0) night.customers.splice(index, 1);
}

function sellableEntries(bar: BarState, prefs: Partial<Record<ItemId, number>>): [ItemId, number][] {
  const out: [ItemId, number][] = [];
  for (const key of Object.keys(prefs)) {
    if (!isItemId(key)) continue;
    const w = prefs[key] ?? 0;
    if (w > 0 && canStock(bar.tier, key)) out.push([key, w]);
  }
  return out;
}

function archetypeCanVisit(bar: BarState, archetype: Archetype): boolean {
  return sellableEntries(bar, archetype.drinks).length > 0;
}

export function nextSpawnInterval(ctx: SimContext, bar: BarState): number {
  const staff = barStaff(ctx, bar);
  const charm = staff.reduce((sum, s) => sum + s.charm, 0);
  let interval =
    BAR_TIERS[bar.tier].spawnIntervalSec /
    (1 + charm * BALANCE.charmSpawnBoost + bar.hype * BALANCE.hypeSpawnBoost);
  if (ctx.state.fever.active) interval *= BALANCE.feverSpawnMultiplier;
  return interval * ctx.rng.range(0.7, 1.3);
}

function buildOrder(ctx: SimContext, bar: BarState, archetype: Archetype): CustomerOrder | null {
  const drinkId = ctx.rng.weighted(sellableEntries(bar, archetype.drinks));
  if (!drinkId) return null;
  let snackId: ItemId | null = null;
  if (ctx.rng.chance(archetype.snackChance)) snackId = ctx.rng.weighted(sellableEntries(bar, archetype.snacks));
  return { drinkId, snackId };
}

function spawnCustomer(ctx: SimContext, bar: BarState): void {
  const { state, rng } = ctx;
  const night = state.night;
  if (!night) return;
  const staff = barStaff(ctx, bar);
  const charm = staff.reduce((sum, s) => sum + s.charm, 0);
  const vipAppeal = staff.reduce((sum, s) => sum + s.vipAppeal, 0);

  const weights: [ArchetypeId, number][] = ARCHETYPE_IDS.map((id) => {
    const a = ARCHETYPES[id];
    if (!archetypeCanVisit(bar, a)) return [id, 0];
    const w = a.baseWeight * (1 + charm * a.charmAffinity * BALANCE.charmArchetypeBoost) * (1 + vipAppeal * a.vipAffinity);
    return [id, w];
  });
  const archetypeId = rng.weighted(weights);
  if (!archetypeId) return;
  const archetype = ARCHETYPES[archetypeId];

  if (customersAt(night, bar.id).length >= BAR_TIERS[bar.tier].seats) {
    night.stats[bar.id].turnedAway += 1;
    ctx.bus.emit('customerTurnedAway', { barId: bar.id, archetypeId });
    return;
  }

  const order = buildOrder(ctx, bar, archetype);
  if (!order) return;
  const drink = ITEMS[order.drinkId];
  const snack = order.snackId ? ITEMS[order.snackId] : null;
  const patience = archetype.patienceSec * rng.range(0.9, 1.1);
  const customer: Customer = {
    id: `c-${state.nextCustomerId++}`,
    barId: bar.id,
    archetypeId,
    order,
    hint: {
      drinkTier: drink.tier,
      drinkFamily: drink.family,
      snackTier: snack?.tier ?? null,
      snackFamily: snack?.family ?? null,
    },
    patience,
    maxPatience: patience,
    arrivedAt: night.elapsed,
    lookSeed: rng.int(0, 0x7fffffff),
  };
  night.customers.push(customer);
  ctx.bus.emit('customerArrived', { barId: bar.id, customerId: customer.id, archetypeId });
}

function breakStreak(ctx: SimContext): void {
  const { state } = ctx;
  if (state.combo > 0) ctx.bus.emit('comboBroken', { previous: state.combo });
  state.combo = 0;
  state.fever.streak = 0;
}

function failCustomer(
  ctx: SimContext,
  customer: Customer,
  reason: FailReason,
  by: ServeActor | 'none',
  staffId: string | null,
): void {
  const night = ctx.state.night;
  if (!night) return;
  const bar = ctx.state.bars[customer.barId];
  removeCustomer(night, customer.id);
  const stats = night.stats[customer.barId];
  if (reason === 'patience') stats.walkouts += 1;
  else stats.failed += 1;
  if (bar) bar.hype = Math.max(0, bar.hype - BALANCE.hypeLossOnFail);
  // Player mistakes and walkouts at the bar you're watching break the streak;
  // staff fumbles and walkouts at other bars cost the sale but not your combo.
  if (by === 'player' || (reason === 'patience' && customer.barId === ctx.state.activeBarId)) breakStreak(ctx);
  ctx.bus.emit('customerFailed', { barId: customer.barId, customerId: customer.id, by, staffId, reason });
}

function startFever(ctx: SimContext): void {
  const { state } = ctx;
  state.fever.active = true;
  state.fever.remaining = BALANCE.feverDurationSec;
  state.fever.streak = 0;
  if (state.night) state.night.feverCount += 1;
  ctx.bus.emit('feverStarted', { durationSec: BALANCE.feverDurationSec });
}

// ---------------------------------------------------------------- serving

/**
 * Core serve resolution, shared by player clicks and staff auto-serve.
 * Invalid requests (unknown customer/ids, wrong phase) return ok:false with no side effects.
 * Valid-but-wrong serves return ok:true with outcome 'wrong_order' / 'out_of_stock'.
 */
export function serveCustomer(
  ctx: SimContext,
  barId: string,
  customerId: string,
  drinkId: string,
  snackId: string | null | undefined,
  by: ServeActor = 'player',
  staffId: string | null = null,
): ActionResult<ServeOutcome> {
  const { state } = ctx;
  const night = state.night;
  if (state.phase !== 'NIGHT' || !night) return fail(`Only allowed in NIGHT (phase is ${state.phase})`);
  const bar = state.bars[barId];
  if (!bar) return fail(`You don't own bar "${barId}"`);
  const customer = night.customers.find((c) => c.id === customerId);
  if (!customer || customer.barId !== barId) return fail(`No customer "${customerId}" waiting at ${barId}`);
  if (!isItemId(drinkId)) return fail(`Unknown drink "${drinkId}"`);
  const snack = snackId ?? null;
  if (snack !== null && !isItemId(snack)) return fail(`Unknown snack "${snack}"`);

  const matches = drinkId === customer.order.drinkId && snack === customer.order.snackId;
  if (!matches) {
    failCustomer(ctx, customer, by === 'staff' ? 'staff_mistake' : 'wrong_order', by, staffId);
    return ok({ outcome: 'wrong_order', revenue: 0, tip: 0, combo: state.combo, fever: state.fever.active });
  }

  const inv = bar.inventory;
  const hasDrink = (inv[drinkId] ?? 0) >= 1;
  const hasSnack = snack === null || (inv[snack] ?? 0) >= 1;
  if (!hasDrink || !hasSnack) {
    failCustomer(ctx, customer, 'out_of_stock', by, staffId);
    return ok({ outcome: 'out_of_stock', revenue: 0, tip: 0, combo: state.combo, fever: state.fever.active });
  }

  inv[drinkId] = (inv[drinkId] ?? 0) - 1;
  if (snack !== null) inv[snack] = (inv[snack] ?? 0) - 1;

  if (by === 'player') {
    state.combo += 1;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.fever.streak += 1;
  }

  const revenue = ITEMS[drinkId].price + (snack !== null ? ITEMS[snack].price : 0);
  const comboMult = 1 + Math.min(state.combo, BALANCE.comboTipCap) * BALANCE.comboTipPerStep;
  const feverMult = state.fever.active ? BALANCE.feverTipMultiplier : 1;
  const tip = Math.round(revenue * ARCHETYPES[customer.archetypeId].tipRate * comboMult * feverMult);

  state.cash += revenue + tip;
  state.lifetimeEarnings += revenue + tip;
  const stats = night.stats[barId];
  stats.served += 1;
  if (by === 'staff') stats.servedByStaff += 1;
  stats.revenue += revenue;
  stats.tips += tip;
  bar.hype = Math.min(1, bar.hype + BALANCE.hypeGainOnServe);
  removeCustomer(night, customer.id);

  const feverNow = state.fever.active;
  ctx.bus.emit('customerServed', { barId, customerId, by, staffId, revenue, tip, combo: state.combo, fever: feverNow });

  if (by === 'player' && !state.fever.active && state.fever.streak >= BALANCE.feverStreakThreshold) startFever(ctx);

  return ok({ outcome: 'served', revenue, tip, combo: state.combo, fever: feverNow });
}

function staffAttempt(ctx: SimContext, staff: StaffMember, bar: BarState): boolean {
  const night = ctx.state.night;
  if (!night) return false;
  let target: Customer | null = null;
  for (const c of night.customers) {
    if (c.barId !== bar.id || night.elapsed - c.arrivedAt < BALANCE.staffReactionSec) continue;
    if (!target || c.patience < target.patience) target = c;
  }
  if (!target) return false;
  if (ctx.rng.chance(staff.accuracy)) {
    serveCustomer(ctx, bar.id, target.id, target.order.drinkId, target.order.snackId, 'staff', staff.id);
  } else {
    failCustomer(ctx, target, 'staff_mistake', 'staff', staff.id);
  }
  return true;
}

// ---------------------------------------------------------------- update

/** Advance the night by dt seconds. Returns true when the shift clock has run out. */
export function stepNight(ctx: SimContext, dt: number): boolean {
  const { state } = ctx;
  const night = state.night;
  if (state.phase !== 'NIGHT' || !night) return false;

  night.elapsed += dt;
  night.timeRemaining = Math.max(0, night.timeRemaining - dt);

  if (state.fever.active) {
    state.fever.remaining -= dt;
    if (state.fever.remaining <= 0) {
      state.fever.active = false;
      state.fever.remaining = 0;
      ctx.bus.emit('feverEnded', {});
    }
  }

  for (const barId of state.barOrder) {
    const bar = state.bars[barId];
    night.spawnTimers[barId] = (night.spawnTimers[barId] ?? 0) - dt;
    if (night.spawnTimers[barId] <= 0) {
      if (night.timeRemaining > BALANCE.lastCallSec) spawnCustomer(ctx, bar);
      night.spawnTimers[barId] = nextSpawnInterval(ctx, bar);
    }
  }

  // Iterate over a snapshot: failCustomer mutates the list.
  for (const customer of [...night.customers]) {
    customer.patience -= dt;
    if (customer.patience <= 0) failCustomer(ctx, customer, 'patience', 'none', null);
  }

  for (const barId of state.barOrder) {
    const bar = state.bars[barId];
    for (const staff of barStaff(ctx, bar)) {
      const t = (night.staffTimers[staff.id] ?? staff.serveIntervalSec) - dt;
      if (t > 0) {
        night.staffTimers[staff.id] = t;
        continue;
      }
      night.staffTimers[staff.id] = staffAttempt(ctx, staff, bar) ? staff.serveIntervalSec : BALANCE.staffIdleRecheckSec;
    }
  }

  return night.timeRemaining <= 0;
}

// ---------------------------------------------------------------- close

/** Close all bars: pay wages, spoil snacks, decay hype, build the report. Clears state.night. */
export function closeNight(ctx: SimContext): NightReport {
  const { state } = ctx;
  const night = state.night;
  if (!night) throw new Error('closeNight called with no active night');

  for (const c of night.customers) night.stats[c.barId].leftAtClose += 1;
  night.customers = [];

  const report: NightReport = {
    day: state.day,
    bars: [],
    totalRevenue: 0,
    totalTips: 0,
    totalWages: 0,
    net: 0,
    bestCombo: state.bestCombo,
    feverCount: night.feverCount,
  };

  for (const barId of state.barOrder) {
    const bar = state.bars[barId];
    const stats = night.stats[barId] ?? emptyBarStats();

    for (const staff of barStaff(ctx, bar)) {
      state.cash -= staff.nightlyWage;
      stats.wages += staff.nightlyWage;
    }

    for (const key of Object.keys(bar.inventory)) {
      if (!isItemId(key) || !ITEMS[key].perishable) continue;
      const qty = bar.inventory[key] ?? 0;
      const lost = Math.floor(qty * BALANCE.snackSpoilageRate);
      if (lost > 0) {
        bar.inventory[key] = qty - lost;
        stats.spoiled[key] = lost;
      }
    }

    bar.hype *= BALANCE.hypeOvernightRetention;

    report.bars.push({ ...stats, barId, name: bar.name });
    report.totalRevenue += stats.revenue;
    report.totalTips += stats.tips;
    report.totalWages += stats.wages;
  }
  report.net = report.totalRevenue + report.totalTips - report.totalWages;

  if (state.fever.active) ctx.bus.emit('feverEnded', {});
  state.fever = { active: false, remaining: 0, streak: 0 };
  state.combo = 0;
  state.night = null;
  return report;
}

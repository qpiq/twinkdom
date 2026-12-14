/**
 * Night shift: walk-ins, patience, click-serving, staff auto-serve, karaoke, Rainbow Fever. Pure logic.
 * The player works one bar alone (state.playerBarId); every other bar runs on its staff, or stays closed.
 */
import { BALANCE } from './balance';
import { ARCHETYPES, ARCHETYPE_IDS, DRINK_IDS, ITEMS, SNACK_IDS, isItemId, type Archetype, type ArchetypeId, type ItemId } from './catalog';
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
  /** karaoke_busy: someone is already singing; nothing happens and the guest keeps waiting. */
  outcome: 'served' | 'wrong_order' | 'out_of_stock' | 'no_karaoke' | 'karaoke_busy';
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
    startStock: {},
    karaokeBusy: {},
  };
  if (!state.playerBarId || !state.bars[state.playerBarId]) state.playerBarId = state.barOrder[0] ?? null;
  for (const barId of state.barOrder) {
    const bar = state.bars[barId];
    night.spawnTimers[barId] = rng.range(0.6, 1.6);
    night.stats[barId] = emptyBarStats();
    night.stats[barId].closed = !isBarOpen(state.playerBarId, bar);
    night.startStock[barId] = { ...bar.inventory };
    night.karaokeBusy[barId] = 0;
    if (barId === state.playerBarId) continue;
    for (const staffId of bar.staffIds) {
      const staff = state.roster[staffId];
      if (staff) night.staffTimers[staffId] = staff.serveIntervalSec * rng.range(0.5, 1);
    }
  }
  state.night = night;
  state.combo = 0;
  state.bestCombo = 0;
  state.fever = { active: false, remaining: 0, streak: 0 };
  state.activeBarId = state.playerBarId;
}

/** A bar opens tonight if the player works it, or at least one staff member does. */
export function isBarOpen(playerBarId: string | null, bar: BarState): boolean {
  return bar.id === playerBarId || bar.staffIds.length > 0;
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

const inStock = (bar: BarState, id: ItemId) => (bar.inventory[id] ?? 0) > 0;

/**
 * Pick one item of a kind. Guests order from what's on the shelves: their favourites first, then
 * anything else in stock. Only when nothing of that kind is stocked do they fall back to their wish list.
 */
function pickStocked(ctx: SimContext, bar: BarState, prefs: Partial<Record<ItemId, number>>, kind: 'drink' | 'snack'): ItemId | null {
  const wanted = sellableEntries(bar, prefs);
  const fav = wanted.filter(([id]) => inStock(bar, id));
  if (fav.length) return ctx.rng.weighted(fav);
  const ids = kind === 'drink' ? DRINK_IDS : SNACK_IDS;
  const any = ids.filter((id) => canStock(bar.tier, id) && inStock(bar, id)).map((id): [ItemId, number] => [id, 1]);
  if (any.length) return ctx.rng.weighted(any);
  return kind === 'drink' ? ctx.rng.weighted(wanted) : null;
}

/** Something the bar could sell but has none of, favouring what this guest likes. */
function pickUnstocked(ctx: SimContext, bar: BarState, archetype: Archetype): ItemId | null {
  for (const [ids, prefs] of [
    [DRINK_IDS, archetype.drinks],
    [SNACK_IDS, archetype.snacks],
  ] as const) {
    const empty = ids.filter((id) => canStock(bar.tier, id) && !inStock(bar, id));
    if (!empty.length) continue;
    return ctx.rng.weighted(empty.map((id): [ItemId, number] => [id, 0.3 + (prefs[id] ?? 0)]));
  }
  return null;
}

function buildOrder(ctx: SimContext, bar: BarState, archetype: Archetype): CustomerOrder | null {
  // A few guests ask for exactly what you don't carry, to nudge you to widen the menu.
  const unstocked = ctx.rng.chance(BALANCE.unstockedRequestChance) ? pickUnstocked(ctx, bar, archetype) : null;
  const unstockedDrink = unstocked && ITEMS[unstocked].kind === 'drink';
  const drinkId = unstockedDrink ? unstocked : pickStocked(ctx, bar, archetype.drinks, 'drink');
  if (!drinkId) return null;
  let snackId: ItemId | null = null;
  if (unstocked && !unstockedDrink) snackId = unstocked;
  else if (ctx.rng.chance(archetype.snackChance)) snackId = pickStocked(ctx, bar, archetype.snacks, 'snack');
  const karaoke = !unstocked && ctx.rng.chance(archetype.karaokeChance);
  return { drinkId, snackId, karaoke, wantsUnstocked: Boolean(unstocked), unstockedItem: unstocked };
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
  // Karaoke-seekers at a bar with no machine take a quick look around and walk out;
  // guests asking for something you don't carry wait a little, then leave disappointed.
  const patience =
    order.karaoke && !bar.hasKaraoke
      ? BALANCE.noKaraokeLeaveSec
      : order.wantsUnstocked
        ? BALANCE.unstockedLeaveSec * rng.range(0.9, 1.1)
        : archetype.patienceSec * rng.range(0.9, 1.1);
  if (order.unstockedItem) {
    const asked = night.stats[bar.id].asked;
    asked[order.unstockedItem] = (asked[order.unstockedItem] ?? 0) + 1;
  }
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
      karaoke: order.karaoke,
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
  if (reason === 'patience' || reason === 'no_karaoke' || reason === 'not_stocked') stats.walkouts += 1;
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
  karaoke = false,
  by: ServeActor = 'player',
  staffId: string | null = null,
): ActionResult<ServeOutcome> {
  const { state } = ctx;
  const night = state.night;
  if (state.phase !== 'NIGHT' || !night) return fail(`Only allowed in NIGHT (phase is ${state.phase})`);
  const bar = state.bars[barId];
  if (!bar) return fail(`You don't own bar "${barId}"`);
  if (by === 'player' && barId !== state.playerBarId) {
    return fail(`You're working at ${state.playerBarId ? state.bars[state.playerBarId]?.name : 'another bar'} tonight — staff run ${bar.name}`);
  }
  const customer = night.customers.find((c) => c.id === customerId);
  if (!customer || customer.barId !== barId) return fail(`No customer "${customerId}" waiting at ${barId}`);
  if (!isItemId(drinkId)) return fail(`Unknown drink "${drinkId}"`);
  const snack = snackId ?? null;
  if (snack !== null && !isItemId(snack)) return fail(`Unknown snack "${snack}"`);

  const matches = drinkId === customer.order.drinkId && snack === customer.order.snackId && karaoke === customer.order.karaoke;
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

  if (karaoke) {
    if (!bar.hasKaraoke) {
      failCustomer(ctx, customer, 'no_karaoke', by, staffId);
      return ok({ outcome: 'no_karaoke', revenue: 0, tip: 0, combo: state.combo, fever: state.fever.active });
    }
    // One singer at a time: the guest keeps waiting (and losing patience) until the mic is free.
    if ((night.karaokeBusy[barId] ?? 0) > 0) return ok({ outcome: 'karaoke_busy', revenue: 0, tip: 0, combo: state.combo, fever: state.fever.active });
    night.karaokeBusy[barId] = BALANCE.karaokeSessionSec;
    night.stats[barId].karaokeSessions += 1;
  }

  inv[drinkId] = (inv[drinkId] ?? 0) - 1;
  if (snack !== null) inv[snack] = (inv[snack] ?? 0) - 1;

  if (by === 'player') {
    state.combo += 1;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.fever.streak += 1;
  }

  const revenue = ITEMS[drinkId].price + (snack !== null ? ITEMS[snack].price : 0) + (karaoke ? BALANCE.karaokeFee : 0);
  // The hotter your combo, the more likely the guest tips (staff serves get the base chance).
  const feverMult = state.fever.active ? BALANCE.feverTipMultiplier : 1;
  const tipped = ctx.rng.chance(tipChance(state, by));
  const tip = tipped ? Math.round(revenue * ARCHETYPES[customer.archetypeId].tipRate * BALANCE.tipSizeMultiplier * feverMult) : 0;

  state.cash += revenue + tip;
  state.lifetimeEarnings += revenue + tip;
  const stats = night.stats[barId];
  stats.sold[drinkId] = (stats.sold[drinkId] ?? 0) + 1;
  if (snack !== null) stats.sold[snack] = (stats.sold[snack] ?? 0) + 1;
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

/** Chance the next guest tips: grows with your combo, certain during Rainbow Fever. */
export function tipChance(state: { combo: number; fever: { active: boolean } }, by: ServeActor = 'player'): number {
  if (state.fever.active) return 1;
  const steps = by === 'player' ? Math.min(state.combo, BALANCE.comboTipCap) : 0;
  return Math.min(1, BALANCE.tipBaseChance + steps * BALANCE.comboTipChancePerStep);
}

function staffAttempt(ctx: SimContext, staff: StaffMember, bar: BarState): boolean {
  const night = ctx.state.night;
  if (!night) return false;
  let target: Customer | null = null;
  for (const c of night.customers) {
    if (c.barId !== bar.id || night.elapsed - c.arrivedAt < BALANCE.staffReactionSec) continue;
    if (c.order.karaoke && bar.hasKaraoke && (night.karaokeBusy[bar.id] ?? 0) > 0) continue; // wait for the mic
    if (c.order.unstockedItem && !inStock(bar, c.order.unstockedItem)) continue; // nothing to pour: they'll leave
    if (!target || c.patience < target.patience) target = c;
  }
  if (!target) return false;
  if (ctx.rng.chance(staff.accuracy)) {
    serveCustomer(ctx, bar.id, target.id, target.order.drinkId, target.order.snackId, target.order.karaoke, 'staff', staff.id);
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
    if (night.stats[barId]?.closed) continue;
    if ((night.karaokeBusy[barId] ?? 0) > 0) night.karaokeBusy[barId] = Math.max(0, night.karaokeBusy[barId] - dt);
    night.spawnTimers[barId] = (night.spawnTimers[barId] ?? 0) - dt;
    if (night.spawnTimers[barId] <= 0) {
      if (night.timeRemaining > BALANCE.lastCallSec) spawnCustomer(ctx, bar);
      night.spawnTimers[barId] = nextSpawnInterval(ctx, bar);
    }
  }

  // Iterate over a snapshot: failCustomer mutates the list.
  for (const customer of [...night.customers]) {
    customer.patience -= dt;
    if (customer.patience <= 0) {
      const bar = state.bars[customer.barId];
      const noMachine = customer.order.karaoke && !bar?.hasKaraoke;
      const unstocked = customer.order.unstockedItem;
      const stillMissing = unstocked !== null && bar !== undefined && !inStock(bar, unstocked);
      failCustomer(ctx, customer, noMachine ? 'no_karaoke' : stillMissing ? 'not_stocked' : 'patience', 'none', null);
    }
  }

  for (const barId of state.barOrder) {
    if (barId === state.playerBarId) continue; // the player's bar is a solo shift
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

/** Close all bars: pay wages, throw out every unsold drink and snack, decay hype, build the report. Clears state.night. */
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
    totalWastedCost: 0,
  };

  for (const barId of state.barOrder) {
    const bar = state.bars[barId];
    const stats = night.stats[barId] ?? emptyBarStats();

    for (const staff of barStaff(ctx, bar)) {
      state.cash -= staff.nightlyWage;
      stats.wages += staff.nightlyWage;
    }

    // Nothing carries over: whatever didn't sell tonight is wasted, and tomorrow starts from zero.
    for (const key of Object.keys(bar.inventory)) {
      if (!isItemId(key)) continue;
      const qty = bar.inventory[key] ?? 0;
      if (qty > 0) {
        stats.wasted[key] = qty;
        stats.wastedCost += qty * ITEMS[key].unitCost;
      }
    }
    bar.inventory = {};
    report.totalWastedCost += stats.wastedCost;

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

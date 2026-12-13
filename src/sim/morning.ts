/** Morning management actions: buy lots, rename, restock, hire, assign. Pure logic. */
import { BALANCE } from './balance';
import { ITEMS, isItemId } from './catalog';
import { BAR_TIERS, DISTRICT_SLOTS, canStock, getSlot, sanitizeBarName } from './district';
import { awardMilestone, checkOwnershipMilestones } from './milestones';
import { hireFee, type StaffMember } from './staff';
import { fail, ok, type ActionResult, type BarState, type SimContext } from './state';

function morningError(ctx: SimContext): string | null {
  return ctx.state.phase === 'MORNING' ? null : `Only allowed in MORNING (phase is ${ctx.state.phase})`;
}

/** Creates the bar record. Does not charge or check phase (used for the starter bar too). */
export function openBar(ctx: SimContext, slotId: string, rawName: unknown): BarState {
  const slot = getSlot(slotId);
  if (!slot) throw new Error(`Unknown slot ${slotId}`);
  const bar: BarState = {
    id: slot.id,
    tier: slot.tier,
    name: sanitizeBarName(rawName, slot.defaultName),
    inventory: {},
    staffIds: [],
    hype: BALANCE.startingHype,
    openedDay: ctx.state.day,
    hasKaraoke: false,
  };
  ctx.state.bars[bar.id] = bar;
  ctx.state.barOrder.push(bar.id);
  // Keep district order stable for tabs and rendering.
  ctx.state.barOrder.sort(
    (a, b) => DISTRICT_SLOTS.findIndex((s) => s.id === a) - DISTRICT_SLOTS.findIndex((s) => s.id === b),
  );
  if (ctx.state.barOrder.length === DISTRICT_SLOTS.length && ctx.state.fullOwnershipDay === null) {
    ctx.state.fullOwnershipDay = ctx.state.day;
  }
  ctx.state.activeBarId ??= bar.id;
  ctx.state.playerBarId ??= bar.id;
  return bar;
}

export function buyBar(ctx: SimContext, slotId: string, rawName?: unknown): ActionResult<{ barId: string; name: string; price: number }> {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const slot = getSlot(slotId);
  if (!slot) return fail(`Unknown slot "${slotId}"`);
  if (ctx.state.bars[slotId]) return fail(`Slot ${slotId} is already owned`);
  const price = BAR_TIERS[slot.tier].purchasePrice;
  if (ctx.state.cash < price) return fail(`Not enough cash: need ¥${price}, have ¥${ctx.state.cash}`);
  ctx.state.cash -= price;
  const bar = openBar(ctx, slotId, rawName);
  ctx.bus.emit('barPurchased', { barId: bar.id, name: bar.name, price });
  checkOwnershipMilestones(ctx);
  return ok({ barId: bar.id, name: bar.name, price });
}

export function renameBar(ctx: SimContext, barId: string, rawName: unknown): ActionResult<{ name: string }> {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const bar = ctx.state.bars[barId];
  if (!bar) return fail(`You don't own bar "${barId}"`);
  bar.name = sanitizeBarName(rawName, bar.name);
  ctx.bus.emit('barRenamed', { barId, name: bar.name });
  return ok({ name: bar.name });
}

export function restock(ctx: SimContext, barId: string, itemId: string, qty: number): ActionResult<{ cost: number; stock: number }> {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const bar = ctx.state.bars[barId];
  if (!bar) return fail(`You don't own bar "${barId}"`);
  if (!isItemId(itemId)) return fail(`Unknown item "${itemId}"`);
  if (!Number.isInteger(qty) || qty < 1 || qty > BALANCE.maxRestockPerOrder) {
    return fail(`Quantity must be an integer 1..${BALANCE.maxRestockPerOrder}`);
  }
  if (!canStock(bar.tier, itemId)) {
    return fail(`${BAR_TIERS[bar.tier].name} can't sell ${ITEMS[itemId].tier}-tier items — upgrade to a bigger lot`);
  }
  const cost = ITEMS[itemId].unitCost * qty;
  if (ctx.state.cash < cost) return fail(`Not enough cash: need ¥${cost}, have ¥${ctx.state.cash}`);
  ctx.state.cash -= cost;
  bar.inventory[itemId] = (bar.inventory[itemId] ?? 0) + qty;
  ctx.bus.emit('restocked', { barId, itemId, qty, cost });
  return ok({ cost, stock: bar.inventory[itemId] ?? 0 });
}

export function hireStaff(ctx: SimContext, candidateId: string): ActionResult<{ staffId: string; fee: number }> {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const index = ctx.state.candidates.findIndex((c) => c.id === candidateId);
  if (index < 0) return fail(`No candidate "${candidateId}" in today's hiring pool`);
  if (Object.keys(ctx.state.roster).length >= BALANCE.maxRosterSize) return fail('Roster is full');
  const candidate = ctx.state.candidates[index];
  const fee = hireFee(candidate);
  if (ctx.state.cash < fee) return fail(`Not enough cash for signing fee ¥${fee}`);
  ctx.state.cash -= fee;
  ctx.state.candidates.splice(index, 1);
  const hired: StaffMember = { ...candidate, hiredDay: ctx.state.day, assignedBarId: null };
  ctx.state.roster[hired.id] = hired;
  ctx.bus.emit('staffHired', { staffId: hired.id, fee });
  awardMilestone(ctx, 'first_hire');
  return ok({ staffId: hired.id, fee });
}

export function unassignStaff(ctx: SimContext, staffId: string): ActionResult {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const staff = ctx.state.roster[staffId];
  if (!staff) return fail(`No staff "${staffId}" on the roster`);
  detachStaff(ctx, staff);
  ctx.bus.emit('staffAssigned', { staffId, barId: null });
  return ok();
}

function detachStaff(ctx: SimContext, staff: StaffMember): void {
  if (!staff.assignedBarId) return;
  const prev = ctx.state.bars[staff.assignedBarId];
  if (prev) prev.staffIds = prev.staffIds.filter((id) => id !== staff.id);
  staff.assignedBarId = null;
}

export function fireStaff(ctx: SimContext, staffId: string): ActionResult {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const staff = ctx.state.roster[staffId];
  if (!staff) return fail(`No staff "${staffId}" on the roster`);
  detachStaff(ctx, staff);
  delete ctx.state.roster[staffId];
  ctx.bus.emit('staffFired', { staffId });
  return ok();
}

export function assignStaff(ctx: SimContext, barId: string, staffId: string): ActionResult {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const bar = ctx.state.bars[barId];
  if (!bar) return fail(`You don't own bar "${barId}"`);
  const staff = ctx.state.roster[staffId];
  if (!staff) return fail(`No staff "${staffId}" on the roster (hire them first)`);
  if (staff.assignedBarId === barId) return ok();
  if (barId === ctx.state.playerBarId) return fail(`You work ${bar.name} alone — staff can only run your other bars`);
  const slots = BAR_TIERS[bar.tier].staffSlots;
  if (bar.staffIds.length >= slots) return fail(`${bar.name} only has ${slots} staff slot(s)`);
  detachStaff(ctx, staff);
  staff.assignedBarId = barId;
  bar.staffIds.push(staffId);
  ctx.bus.emit('staffAssigned', { staffId, barId });
  return ok();
}

/** Choose the bar the player works (alone) tonight. Staff stationed there go back to the roster. */
export function setPlayerBar(ctx: SimContext, barId: string): ActionResult {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const bar = ctx.state.bars[barId];
  if (!bar) return fail(`You don't own bar "${barId}"`);
  if (ctx.state.playerBarId === barId) return ok();
  for (const staffId of [...bar.staffIds]) {
    const staff = ctx.state.roster[staffId];
    if (!staff) continue;
    detachStaff(ctx, staff);
    ctx.bus.emit('staffAssigned', { staffId, barId: null });
  }
  ctx.state.playerBarId = barId;
  ctx.state.activeBarId = barId;
  ctx.bus.emit('playerBarChanged', { barId });
  return ok();
}

export function buyKaraoke(ctx: SimContext, barId: string): ActionResult<{ cost: number }> {
  const phaseErr = morningError(ctx);
  if (phaseErr) return fail(phaseErr);
  const bar = ctx.state.bars[barId];
  if (!bar) return fail(`You don't own bar "${barId}"`);
  if (bar.hasKaraoke) return fail(`${bar.name} already has karaoke`);
  const cost = BALANCE.karaokeInstallCost;
  if (ctx.state.cash < cost) return fail(`Not enough cash: need ¥${cost}, have ¥${ctx.state.cash}`);
  ctx.state.cash -= cost;
  bar.hasKaraoke = true;
  ctx.bus.emit('karaokeInstalled', { barId, cost });
  return ok({ cost });
}

/** Serializable game state + shared result types. */
import type { EventBus } from '../core/events';
import type { Phase } from '../core/phases';
import type { Rng } from '../core/rng';
import { BALANCE } from './balance';
import type { ArchetypeId, ItemFamily, ItemId, Tier } from './catalog';
import type { BarTierId } from './district';
import type { StaffMember } from './staff';
import type { GameEvents } from './events';

export type Inventory = Partial<Record<ItemId, number>>;

export interface BarState {
  /** Bars are keyed by the district slot they occupy: barId === slotId. */
  id: string;
  tier: BarTierId;
  name: string;
  inventory: Inventory;
  staffIds: string[];
  /** 0..1 popularity; boosts walk-ins. */
  hype: number;
  openedDay: number;
}

export interface CustomerOrder {
  drinkId: ItemId;
  snackId: ItemId | null;
}

/** What the speech bubble may reveal: tier + family of each wanted item. */
export interface OrderHint {
  drinkTier: Tier;
  drinkFamily: ItemFamily;
  snackTier: Tier | null;
  snackFamily: ItemFamily | null;
}

export interface Customer {
  id: string;
  barId: string;
  archetypeId: ArchetypeId;
  order: CustomerOrder;
  hint: OrderHint;
  patience: number;
  maxPatience: number;
  arrivedAt: number;
  /** Portrait seed for the renderer. */
  lookSeed: number;
}

export interface BarNightStats {
  served: number;
  servedByStaff: number;
  failed: number;
  walkouts: number;
  turnedAway: number;
  leftAtClose: number;
  revenue: number;
  tips: number;
  wages: number;
  spoiled: Inventory;
}

export interface NightState {
  durationSec: number;
  timeRemaining: number;
  elapsed: number;
  customers: Customer[];
  spawnTimers: Record<string, number>;
  staffTimers: Record<string, number>;
  stats: Record<string, BarNightStats>;
  feverCount: number;
}

export interface FeverState {
  active: boolean;
  remaining: number;
  /** Consecutive clean player serves toward the next Fever. */
  streak: number;
}

export interface NightReport {
  day: number;
  bars: (BarNightStats & { barId: string; name: string })[];
  totalRevenue: number;
  totalTips: number;
  totalWages: number;
  net: number;
  bestCombo: number;
  feverCount: number;
}

export interface RentReport {
  day: number;
  amount: number;
  cashBefore: number;
  cashAfter: number;
  outcome: 'paid' | 'bankrupt' | 'victory';
}

export type MilestoneId = 'opening' | 'first_hire' | 'first_expansion' | 'half_town' | 'district_legend';

export interface GameState {
  seed: number;
  phase: Phase;
  day: number;
  cash: number;
  bars: Record<string, BarState>;
  barOrder: string[];
  roster: Record<string, StaffMember>;
  candidates: StaffMember[];
  night: NightState | null;
  activeBarId: string | null;
  combo: number;
  bestCombo: number;
  fever: FeverState;
  lifetimeEarnings: number;
  milestones: MilestoneId[];
  /** Day the final district lot was acquired (null until the whole town is owned). */
  fullOwnershipDay: number | null;
  lastNightReport: NightReport | null;
  lastRentReport: RentReport | null;
  nextCustomerId: number;
  nextStaffId: number;
}

export interface SimContext {
  state: GameState;
  rng: Rng;
  bus: EventBus<GameEvents>;
}

export type ActionResult<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function ok(): ActionResult;
export function ok<T>(value: T): ActionResult<T>;
export function ok<T>(value?: T): ActionResult<T | undefined> {
  return { ok: true, value };
}

export function fail<T = undefined>(error: string): ActionResult<T> {
  return { ok: false, error };
}

export function emptyBarStats(): BarNightStats {
  return { served: 0, servedByStaff: 0, failed: 0, walkouts: 0, turnedAway: 0, leftAtClose: 0, revenue: 0, tips: 0, wages: 0, spoiled: {} };
}

export function createInitialState(seed: number): GameState {
  return {
    seed,
    phase: 'TITLE',
    day: 0,
    cash: BALANCE.startingCash,
    bars: {},
    barOrder: [],
    roster: {},
    candidates: [],
    night: null,
    activeBarId: null,
    combo: 0,
    bestCombo: 0,
    fever: { active: false, remaining: 0, streak: 0 },
    lifetimeEarnings: 0,
    milestones: [],
    fullOwnershipDay: null,
    lastNightReport: null,
    lastRentReport: null,
    nextCustomerId: 1,
    nextStaffId: 1,
  };
}

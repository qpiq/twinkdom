/** Tokyo gay-district lots, bar tiers, naming and rent rules. */
import { BALANCE } from './balance';
import { ITEMS, type ItemId, type Tier } from './catalog';

export type BarTierId = 'tiny' | 'corner' | 'flagship';

export interface BarTierDef {
  id: BarTierId;
  name: string;
  seats: number;
  staffSlots: number;
  purchasePrice: number;
  weeklyRent: number;
  /** Mean seconds between walk-ins before staff charm / hype modifiers. */
  spawnIntervalSec: number;
  /** Which item tiers this bar can stock and sell. */
  itemTiers: readonly Tier[];
}

export const BAR_TIERS: Readonly<Record<BarTierId, BarTierDef>> = {
  tiny: { id: 'tiny', name: 'Tiny Alley Bar', seats: 5, staffSlots: 1, purchasePrice: 120_000, weeklyRent: 40_000, spawnIntervalSec: 3.4, itemTiers: ['cheap'] },
  corner: { id: 'corner', name: 'Mid-Size Corner Lounge', seats: 10, staffSlots: 2, purchasePrice: 600_000, weeklyRent: 120_000, spawnIntervalSec: 2.2, itemTiers: ['cheap', 'mid', 'premium'] },
  flagship: { id: 'flagship', name: 'Flagship Club', seats: 18, staffSlots: 3, purchasePrice: 1_800_000, weeklyRent: 320_000, spawnIntervalSec: 1.3, itemTiers: ['cheap', 'mid', 'premium'] },
};

export interface DistrictSlot {
  id: string;
  address: string;
  tier: BarTierId;
  defaultName: string;
  /** Map grid position (world units on the XZ plane) for the renderer. */
  x: number;
  z: number;
}

export const STARTER_SLOT_ID = 'lot-01';

export const DISTRICT_SLOTS: readonly DistrictSlot[] = [
  { id: 'lot-01', address: 'Naka-dōri 2-14 (back alley)', tier: 'tiny', defaultName: 'Little Rainbow', x: -6, z: 3 },
  { id: 'lot-02', address: 'Naka-dōri 2-17', tier: 'tiny', defaultName: 'Lantern Nook', x: -3, z: 3 },
  { id: 'lot-03', address: 'Sakura Lane 1-4', tier: 'tiny', defaultName: 'Peach Tumbler', x: 3, z: 3 },
  { id: 'lot-04', address: 'Sakura Lane 1-9', tier: 'tiny', defaultName: 'Neon Mochi', x: 6, z: 3 },
  { id: 'lot-05', address: 'Crosswalk Corner 3-1', tier: 'corner', defaultName: 'Prism Lounge', x: -5, z: -1.5 },
  { id: 'lot-06', address: 'Crosswalk Corner 3-2', tier: 'corner', defaultName: 'Velvet Koi', x: 0, z: -1.5 },
  { id: 'lot-07', address: 'Pride Plaza 4-6', tier: 'corner', defaultName: 'Starlight Sour', x: 5, z: -1.5 },
  { id: 'lot-08', address: 'Main Avenue 5-1', tier: 'flagship', defaultName: 'Club Aurora', x: -3.5, z: -6 },
  { id: 'lot-09', address: 'Main Avenue 5-8', tier: 'flagship', defaultName: 'Twinkdom Tower', x: 3.5, z: -6 },
];

export function getSlot(slotId: string): DistrictSlot | undefined {
  return DISTRICT_SLOTS.find((slot) => slot.id === slotId);
}

/** Trim, collapse whitespace, strip control chars, clamp length; fall back if empty. */
export function sanitizeBarName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return [...cleaned].slice(0, BALANCE.maxBarNameLength).join('');
}

export function canStock(tier: BarTierId, itemId: ItemId): boolean {
  return BAR_TIERS[tier].itemTiers.includes(ITEMS[itemId].tier);
}

export function isRentDay(day: number): boolean {
  return day > 0 && day % BALANCE.rentPeriodDays === 0;
}

/** 0 means rent is deducted at the end of tonight. */
export function daysUntilRent(day: number): number {
  const mod = day % BALANCE.rentPeriodDays;
  return mod === 0 ? 0 : BALANCE.rentPeriodDays - mod;
}

export function weeklyRentFor(tiers: readonly BarTierId[]): number {
  return tiers.reduce((sum, tier) => sum + BAR_TIERS[tier].weeklyRent, 0);
}

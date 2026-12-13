/** Drinks, snacks and customer archetypes. Pure data + lookups. */
import { BALANCE } from './balance';

export type Tier = 'cheap' | 'mid' | 'premium';
export const TIERS: readonly Tier[] = ['cheap', 'mid', 'premium'];

export type ItemKind = 'drink' | 'snack';

export type ItemId =
  | 'beer'
  | 'chuhai'
  | 'sake'
  | 'whisky'
  | 'cocktail'
  | 'champagne'
  | 'dom_perignon'
  | 'edamame'
  | 'chips'
  | 'sweets'
  | 'ramen'
  | 'sushi';

/** Visual "family" used for speech-bubble hints (one per item). */
export type ItemFamily = ItemId;

export interface CatalogItem {
  id: ItemId;
  name: string;
  jpName: string;
  kind: ItemKind;
  tier: Tier;
  family: ItemFamily;
  /** Wholesale cost paid in the Morning, per unit. */
  unitCost: number;
  /** Menu price earned per serve. */
  price: number;
  /** Perishable items lose a fraction of unsold stock overnight. */
  perishable: boolean;
}

/** `baseCost` is the wholesale list price; what the player pays includes BALANCE.stockCostMultiplier. */
const item = (id: ItemId, name: string, jpName: string, kind: ItemKind, tier: Tier, baseCost: number, price: number): CatalogItem => ({
  id, name, jpName, kind, tier, family: id, unitCost: Math.round(baseCost * BALANCE.stockCostMultiplier), price, perishable: kind === 'snack',
});

/** Listed cheap -> expensive within each kind (UI order follows this). */
export const ITEMS: Readonly<Record<ItemId, CatalogItem>> = {
  beer: item('beer', 'Draft Beer', '生ビール', 'drink', 'cheap', 150, 600),
  chuhai: item('chuhai', 'Chuhai', 'チューハイ', 'drink', 'cheap', 180, 700),
  sake: item('sake', 'Sake', '日本酒', 'drink', 'cheap', 250, 900),
  whisky: item('whisky', 'Whisky', 'ウイスキー', 'drink', 'mid', 450, 1500),
  cocktail: item('cocktail', 'Cocktail', 'カクテル', 'drink', 'mid', 550, 1800),
  champagne: item('champagne', 'Champagne', 'シャンパン', 'drink', 'premium', 2500, 8000),
  dom_perignon: item('dom_perignon', 'Dom Pérignon', 'ドンペリ', 'drink', 'premium', 7000, 20000),
  edamame: item('edamame', 'Edamame', '枝豆', 'snack', 'cheap', 80, 400),
  chips: item('chips', 'Chips', 'ポテチ', 'snack', 'cheap', 100, 500),
  sweets: item('sweets', 'Sweets', 'スイーツ', 'snack', 'mid', 250, 900),
  ramen: item('ramen', 'Ramen', 'ラーメン', 'snack', 'mid', 380, 1300),
  sushi: item('sushi', 'Sushi', '寿司', 'snack', 'premium', 1100, 3500),
};

export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const DRINK_IDS = ITEM_IDS.filter((id) => ITEMS[id].kind === 'drink');
export const SNACK_IDS = ITEM_IDS.filter((id) => ITEMS[id].kind === 'snack');

export function isItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ITEMS, value);
}

export type ArchetypeId = 'salaryman' | 'clubber' | 'bear' | 'twink' | 'vip' | 'hungry';

export interface Archetype {
  id: ArchetypeId;
  name: string;
  /** Visual look tags consumed by the portrait generator. */
  lookTags: readonly string[];
  /** Emoji/mood cue for speech bubbles. */
  moodCue: string;
  baseWeight: number;
  /** Seconds of patience before walking out. */
  patienceSec: number;
  /** Fraction of the bill tipped on a correct serve. */
  tipRate: number;
  /** Probability the order includes a snack. */
  snackChance: number;
  /** Probability the guest wants a karaoke session (they leave if the bar has no machine). */
  karaokeChance: number;
  /** Weighted drink preferences; filtered by what the bar tier can sell. */
  drinks: Partial<Record<ItemId, number>>;
  snacks: Partial<Record<ItemId, number>>;
  /** How strongly staff charm pulls this archetype in. */
  charmAffinity: number;
  /** How strongly veteran staff (VIP appeal) pull this archetype in. */
  vipAffinity: number;
}

export const ARCHETYPES: Readonly<Record<ArchetypeId, Archetype>> = {
  salaryman: {
    id: 'salaryman', name: 'Salaryman after work', lookTags: ['suit', 'loosened-tie', 'short-hair', 'tired-smile'], moodCue: '💼',
    baseWeight: 3, patienceSec: 12, tipRate: 0.05, snackChance: 0.6, karaokeChance: 0.12,
    drinks: { beer: 3, chuhai: 2, sake: 2, whisky: 1 }, snacks: { edamame: 2, chips: 1, ramen: 2 },
    charmAffinity: 0.6, vipAffinity: 0.2,
  },
  clubber: {
    id: 'clubber', name: 'Trendy Shinjuku clubber', lookTags: ['bleached-hair', 'mesh-top', 'earrings', 'glitter'], moodCue: '🪩',
    baseWeight: 2.5, patienceSec: 9, tipRate: 0.08, snackChance: 0.3, karaokeChance: 0.1,
    drinks: { cocktail: 3, chuhai: 2, beer: 1, champagne: 0.6 }, snacks: { chips: 1, sweets: 1 },
    charmAffinity: 1.4, vipAffinity: 0,
  },
  bear: {
    id: 'bear', name: 'Muscle bear', lookTags: ['beard', 'tank-top', 'broad-shoulders', 'cap'], moodCue: '💪',
    baseWeight: 2, patienceSec: 13, tipRate: 0.06, snackChance: 0.7, karaokeChance: 0.05,
    drinks: { beer: 3, sake: 1, chuhai: 1, whisky: 1 }, snacks: { ramen: 3, edamame: 1, chips: 1 },
    charmAffinity: 0.8, vipAffinity: 0.2,
  },
  twink: {
    id: 'twink', name: 'Stylish twink', lookTags: ['fluffy-hair', 'oversized-sweater', 'choker', 'sparkly-eyes'], moodCue: '✨',
    baseWeight: 2.5, patienceSec: 10, tipRate: 0.1, snackChance: 0.5, karaokeChance: 0.12,
    drinks: { cocktail: 2, chuhai: 2, sake: 0.5, champagne: 1 }, snacks: { sweets: 3, chips: 1, sushi: 0.5 },
    charmAffinity: 1.5, vipAffinity: 0.1,
  },
  vip: {
    id: 'vip', name: 'Wealthy VIP', lookTags: ['tailored-blazer', 'slick-hair', 'watch', 'sunglasses'], moodCue: '💎',
    baseWeight: 0.6, patienceSec: 14, tipRate: 0.2, snackChance: 0.6, karaokeChance: 0.06,
    drinks: { champagne: 3, dom_perignon: 1.2, whisky: 2, cocktail: 1 }, snacks: { sushi: 3, sweets: 1 },
    charmAffinity: 0.2, vipAffinity: 1.5,
  },
  hungry: {
    id: 'hungry', name: 'Hungry late-night visitor', lookTags: ['hoodie', 'messy-hair', 'backpack', 'drooling'], moodCue: '🍜',
    baseWeight: 1.5, patienceSec: 11, tipRate: 0.04, snackChance: 1, karaokeChance: 0.03,
    drinks: { beer: 2, chuhai: 2, sake: 1 }, snacks: { ramen: 3, chips: 2, edamame: 1, sushi: 0.5 },
    charmAffinity: 0.5, vipAffinity: 0,
  },
};

export const ARCHETYPE_IDS = Object.keys(ARCHETYPES) as ArchetypeId[];

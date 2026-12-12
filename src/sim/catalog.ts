/** Drinks, snacks and customer archetypes. Pure data + lookups. */

export type Tier = 'cheap' | 'mid' | 'premium';
export const TIERS: readonly Tier[] = ['cheap', 'mid', 'premium'];

export type ItemKind = 'drink' | 'snack';

export type ItemId =
  | 'chuhi'
  | 'beer'
  | 'gin_tonic'
  | 'umeshu_soda'
  | 'champagne'
  | 'whisky'
  | 'edamame'
  | 'karaage'
  | 'gyoza'
  | 'cheese_plate'
  | 'parfait';

/** Visual "family" used for speech-bubble hints (tier + family uniquely identify an item). */
export type ItemFamily =
  | 'highball'
  | 'beer'
  | 'cocktail'
  | 'plum'
  | 'bubbly'
  | 'spirit'
  | 'beans'
  | 'fried'
  | 'dumpling'
  | 'platter'
  | 'sweet';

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

export const ITEMS: Readonly<Record<ItemId, CatalogItem>> = {
  chuhi: { id: 'chuhi', name: 'Chu-Hi Highball', jpName: 'チューハイ', kind: 'drink', tier: 'cheap', family: 'highball', unitCost: 150, price: 800, perishable: false },
  beer: { id: 'beer', name: 'Draft Beer', jpName: '生ビール', kind: 'drink', tier: 'cheap', family: 'beer', unitCost: 200, price: 900, perishable: false },
  gin_tonic: { id: 'gin_tonic', name: 'Craft Gin & Tonic', jpName: 'ジントニック', kind: 'drink', tier: 'mid', family: 'cocktail', unitCost: 350, price: 1200, perishable: false },
  umeshu_soda: { id: 'umeshu_soda', name: 'Umeshu Soda', jpName: '梅酒ソーダ', kind: 'drink', tier: 'mid', family: 'plum', unitCost: 300, price: 1000, perishable: false },
  champagne: { id: 'champagne', name: 'Sparkling Rosé Champagne', jpName: 'シャンパン', kind: 'drink', tier: 'premium', family: 'bubbly', unitCost: 2500, price: 9000, perishable: false },
  whisky: { id: 'whisky', name: 'Vintage Whisky', jpName: 'ヴィンテージウイスキー', kind: 'drink', tier: 'premium', family: 'spirit', unitCost: 1400, price: 4500, perishable: false },
  edamame: { id: 'edamame', name: 'Edamame', jpName: '枝豆', kind: 'snack', tier: 'cheap', family: 'beans', unitCost: 80, price: 500, perishable: true },
  karaage: { id: 'karaage', name: 'Karaage', jpName: '唐揚げ', kind: 'snack', tier: 'cheap', family: 'fried', unitCost: 180, price: 800, perishable: true },
  gyoza: { id: 'gyoza', name: 'Gyoza Platter', jpName: '餃子', kind: 'snack', tier: 'mid', family: 'dumpling', unitCost: 250, price: 900, perishable: true },
  cheese_plate: { id: 'cheese_plate', name: 'Cheese Plate', jpName: 'チーズ盛り', kind: 'snack', tier: 'mid', family: 'platter', unitCost: 450, price: 1400, perishable: true },
  parfait: { id: 'parfait', name: 'Luxury Fruit Parfait', jpName: 'フルーツパフェ', kind: 'snack', tier: 'premium', family: 'sweet', unitCost: 900, price: 2800, perishable: true },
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
    baseWeight: 3, patienceSec: 12, tipRate: 0.05, snackChance: 0.6,
    drinks: { beer: 3, chuhi: 2, whisky: 1 }, snacks: { edamame: 2, karaage: 2, gyoza: 1 },
    charmAffinity: 0.6, vipAffinity: 0.2,
  },
  clubber: {
    id: 'clubber', name: 'Trendy Shinjuku clubber', lookTags: ['bleached-hair', 'mesh-top', 'earrings', 'glitter'], moodCue: '🪩',
    baseWeight: 2.5, patienceSec: 9, tipRate: 0.08, snackChance: 0.25,
    drinks: { gin_tonic: 3, chuhi: 2, umeshu_soda: 1, champagne: 0.5 }, snacks: { edamame: 1, cheese_plate: 1 },
    charmAffinity: 1.4, vipAffinity: 0,
  },
  bear: {
    id: 'bear', name: 'Muscle bear', lookTags: ['beard', 'tank-top', 'broad-shoulders', 'cap'], moodCue: '💪',
    baseWeight: 2, patienceSec: 13, tipRate: 0.06, snackChance: 0.7,
    drinks: { beer: 3, chuhi: 1, whisky: 1 }, snacks: { karaage: 3, gyoza: 2 },
    charmAffinity: 0.8, vipAffinity: 0.2,
  },
  twink: {
    id: 'twink', name: 'Stylish twink', lookTags: ['fluffy-hair', 'oversized-sweater', 'choker', 'sparkly-eyes'], moodCue: '✨',
    baseWeight: 2.5, patienceSec: 10, tipRate: 0.1, snackChance: 0.5,
    drinks: { umeshu_soda: 3, chuhi: 2, gin_tonic: 1, champagne: 1 }, snacks: { parfait: 2, edamame: 1, cheese_plate: 1 },
    charmAffinity: 1.5, vipAffinity: 0.1,
  },
  vip: {
    id: 'vip', name: 'Wealthy VIP', lookTags: ['tailored-blazer', 'slick-hair', 'watch', 'sunglasses'], moodCue: '💎',
    baseWeight: 0.6, patienceSec: 14, tipRate: 0.2, snackChance: 0.6,
    drinks: { champagne: 3, whisky: 2, gin_tonic: 1 }, snacks: { cheese_plate: 2, parfait: 2 },
    charmAffinity: 0.2, vipAffinity: 1.5,
  },
  hungry: {
    id: 'hungry', name: 'Hungry late-night visitor', lookTags: ['hoodie', 'messy-hair', 'backpack', 'drooling'], moodCue: '🍜',
    baseWeight: 1.5, patienceSec: 11, tipRate: 0.04, snackChance: 1,
    drinks: { beer: 2, chuhi: 2, umeshu_soda: 1 }, snacks: { karaage: 2, gyoza: 2, edamame: 1, cheese_plate: 1 },
    charmAffinity: 0.5, vipAffinity: 0,
  },
};

export const ARCHETYPE_IDS = Object.keys(ARCHETYPES) as ArchetypeId[];

/** Staff roster: rookie (charm, sloppy) -> veteran (accurate, less novelty pull). */
import type { Rng } from '../core/rng';
import { BALANCE } from './balance';

export type StaffLevel = 'rookie' | 'balanced' | 'veteran';

export interface StaffLevelDef {
  level: StaffLevel;
  title: string;
  charm: readonly [number, number];
  accuracy: readonly [number, number];
  /** Seconds between auto-serve attempts. */
  serveIntervalSec: number;
  /** Paid per night worked (only when assigned to a bar). */
  nightlyWage: number;
  /** Boost to VIP walk-ins at the bar. */
  vipAppeal: number;
}

export const STAFF_LEVELS: Readonly<Record<StaffLevel, StaffLevelDef>> = {
  rookie: { level: 'rookie', title: 'Rookie', charm: [0.8, 1.0], accuracy: [0.45, 0.6], serveIntervalSec: 5.0, nightlyWage: 4_500, vipAppeal: 0 },
  balanced: { level: 'balanced', title: 'Charismatic', charm: [0.5, 0.65], accuracy: [0.7, 0.8], serveIntervalSec: 3.8, nightlyWage: 10_000, vipAppeal: 0.3 },
  veteran: { level: 'veteran', title: 'Veteran', charm: [0.2, 0.35], accuracy: [0.92, 0.98], serveIntervalSec: 2.8, nightlyWage: 16_000, vipAppeal: 1.0 },
};

export interface StaffLook {
  hairHue: number;
  hairStyle: number;
  skinTone: number;
  outfit: number;
  accessory: number;
  eyeHue: number;
}

export interface StaffMember {
  id: string;
  name: string;
  level: StaffLevel;
  charm: number;
  accuracy: number;
  serveIntervalSec: number;
  nightlyWage: number;
  vipAppeal: number;
  look: StaffLook;
  assignedBarId: string | null;
  hiredDay: number | null;
}

const NAMES = [
  'Haruto', 'Ren', 'Sota', 'Yuki', 'Kaito', 'Minato', 'Riku', 'Hayato', 'Daichi', 'Shun',
  'Takumi', 'Kenji', 'Leo', 'Mateo', 'Jun', 'Arata', 'Hikaru', 'Sora', 'Kai', 'Noah',
  'Rafael', 'Joon', 'Theo', 'Aoi', 'Itsuki', 'Ryo', 'Nico', 'Malik', 'Tomo', 'Eli',
];

export function hireFee(staff: Pick<StaffMember, 'nightlyWage'>): number {
  return staff.nightlyWage * BALANCE.hireFeeWageMultiplier;
}

export function generateStaff(rng: Rng, id: string, level?: StaffLevel): StaffMember {
  const lv: StaffLevel = level ?? rng.weighted<StaffLevel>([['rookie', 3], ['balanced', 2], ['veteran', 1.2]]) ?? 'rookie';
  const def = STAFF_LEVELS[lv];
  const round2 = (v: number) => Math.round(v * 100) / 100;
  return {
    id,
    name: rng.pick(NAMES),
    level: lv,
    charm: round2(rng.range(def.charm[0], def.charm[1])),
    accuracy: round2(rng.range(def.accuracy[0], def.accuracy[1])),
    serveIntervalSec: def.serveIntervalSec,
    nightlyWage: def.nightlyWage,
    vipAppeal: def.vipAppeal,
    look: {
      hairHue: rng.int(0, 359),
      hairStyle: rng.int(0, 7),
      skinTone: rng.int(0, 5),
      outfit: rng.int(0, 5),
      accessory: rng.int(0, 4),
      eyeHue: rng.int(0, 359),
    },
    assignedBarId: null,
    hiredDay: null,
  };
}

/** A fresh hiring pool that always contains at least one of each level. */
export function generateCandidatePool(rng: Rng, nextId: () => string, size = BALANCE.candidatePoolSize): StaffMember[] {
  const fixed: StaffLevel[] = ['rookie', 'balanced', 'veteran'];
  const pool: StaffMember[] = [];
  for (let i = 0; i < size; i++) pool.push(generateStaff(rng, nextId(), fixed[i]));
  return pool;
}

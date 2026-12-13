/** Staff roster: rookie (charm, sloppy) -> veteran (accurate, less novelty pull). */
import type { Rng } from '../core/rng';
import { BALANCE } from './balance';
import { STAFF_PORTRAITS } from './portraitManifest';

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
  /** Index into STAFF_PORTRAITS[level]: which portrait art this staff member wears. */
  face: number;
  assignedBarId: string | null;
  hiredDay: number | null;
}

/** The district's signature bartenders: drawn first, so they show up in the hiring pool often. */
export const FEATURED_NAMES = ['Shogo', 'Tomo', 'Tarou', 'Lukas', 'Ryo', 'Kelvin', 'Akira', 'Bruno', 'Santi'] as const;
/** Everyone else, used once the featured names are all taken. */
const OTHER_NAMES = [
  'Haruto', 'Ren', 'Sota', 'Yuki', 'Kaito', 'Minato', 'Riku', 'Hayato', 'Daichi', 'Shun',
  'Takumi', 'Kenji', 'Leo', 'Mateo', 'Jun', 'Arata', 'Hikaru', 'Sora', 'Kai', 'Noah',
  'Rafael', 'Joon', 'Theo', 'Aoi', 'Itsuki', 'Nico', 'Malik', 'Eli',
];

/** A name nobody in `taken` has: a free featured name 80% of the time (always, while the rest are used up), else another. */
function pickName(rng: Rng, taken: ReadonlySet<string>): string {
  const featured = FEATURED_NAMES.filter((n) => !taken.has(n));
  const others = OTHER_NAMES.filter((n) => !taken.has(n));
  if (featured.length && (!others.length || rng.chance(0.8))) return rng.pick(featured);
  if (others.length) return rng.pick(others);
  return rng.pick([...FEATURED_NAMES, ...OTHER_NAMES]);
}

export function hireFee(staff: Pick<StaffMember, 'nightlyWage'>): number {
  return staff.nightlyWage * BALANCE.hireFeeWageMultiplier;
}

/** Key for a staff face, unique across levels. */
export function faceKey(level: StaffLevel, face: number): string {
  return `${level}:${face}`;
}

/** Pick a portrait for `level` that nobody in `taken` is wearing (repeats only once every face is used). */
function pickFace(rng: Rng, level: StaffLevel, taken: ReadonlySet<string>): number {
  const count = Math.max(1, STAFF_PORTRAITS[level].length);
  const free: number[] = [];
  for (let i = 0; i < count; i++) if (!taken.has(faceKey(level, i))) free.push(i);
  return free.length > 0 ? rng.pick(free) : rng.int(0, count - 1);
}

export function generateStaff(
  rng: Rng,
  id: string,
  level?: StaffLevel,
  takenFaces: ReadonlySet<string> = new Set(),
  takenNames: ReadonlySet<string> = new Set(),
): StaffMember {
  const lv: StaffLevel = level ?? rng.weighted<StaffLevel>([['rookie', 3], ['balanced', 2], ['veteran', 1.2]]) ?? 'rookie';
  const def = STAFF_LEVELS[lv];
  const round2 = (v: number) => Math.round(v * 100) / 100;
  return {
    id,
    name: pickName(rng, takenNames),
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
    face: pickFace(rng, lv, takenFaces),
    assignedBarId: null,
    hiredDay: null,
  };
}

/** A fresh hiring pool that always contains at least one of each level. */
export function generateCandidatePool(
  rng: Rng,
  nextId: () => string,
  size = BALANCE.candidatePoolSize,
  existing: Iterable<Pick<StaffMember, 'level' | 'face' | 'name'>> = [],
): StaffMember[] {
  const fixed: StaffLevel[] = ['rookie', 'balanced', 'veteran'];
  const taken = new Set<string>();
  const names = new Set<string>();
  for (const s of existing) {
    taken.add(faceKey(s.level, s.face));
    names.add(s.name);
  }
  const pool: StaffMember[] = [];
  for (let i = 0; i < size; i++) {
    const st = generateStaff(rng, nextId(), fixed[i], taken, names);
    taken.add(faceKey(st.level, st.face));
    names.add(st.name);
    pool.push(st);
  }
  return pool;
}

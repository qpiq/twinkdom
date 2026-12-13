/** All tunable economy/feel constants live here. Pure data, no Three.js. */
export const BALANCE = {
  startingCash: 50_000,
  /** An item at or below this many units (but above 0) counts as running low in the UI. */
  lowStockQty: 4,
  rentPeriodDays: 7,

  nightDurationSec: 50,
  /** No new walk-ins during the final seconds of the night ("last call"). */
  lastCallSec: 4,
  /** Fixed step used by tick() so automated tests are deterministic. */
  fixedStepSec: 1 / 20,

  feverStreakThreshold: 5,
  feverDurationSec: 10,
  feverTipMultiplier: 2,
  feverSpawnMultiplier: 0.8,
  /** Tip bonus per combo step, capped at comboTipCap steps. */
  comboTipPerStep: 0.05,
  comboTipCap: 10,

  hypeGainOnServe: 0.02,
  hypeLossOnFail: 0.04,
  hypeOvernightRetention: 0.85,
  startingHype: 0.1,

  charmSpawnBoost: 0.5,
  hypeSpawnBoost: 0.6,
  charmArchetypeBoost: 0.3,

  /** Fraction of each perishable (snack) stack lost overnight, floored. */
  snackSpoilageRate: 0.2,
  maxRestockPerOrder: 500,

  /** Staff wait this long before grabbing a new customer, so the player can react first. */
  staffReactionSec: 0.6,
  staffIdleRecheckSec: 0.25,
  hireFeeWageMultiplier: 2,
  candidatePoolSize: 6,
  maxRosterSize: 12,

  maxBarNameLength: 24,

  /** Karaoke: one machine per bar, bought once; one singer at a time. */
  karaokeInstallCost: 150_000,
  karaokeFee: 8_000,
  karaokeSessionSec: 10,
  /** A karaoke-seeker at a bar with no machine looks around this long, then leaves. */
  noKaraokeLeaveSec: 2.5,
} as const;

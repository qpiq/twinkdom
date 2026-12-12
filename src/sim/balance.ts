/** All tunable economy/feel constants live here. Pure data, no Three.js. */
export const BALANCE = {
  startingCash: 200_000,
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
} as const;

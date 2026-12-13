/** All tunable economy/feel constants live here. Pure data, no Three.js. */
export const BALANCE = {
  startingCash: 50_000,
  /** An item at or below this many units (but above 0) counts as running low in the UI. */
  lowStockQty: 4,
  /** Wholesale markup applied to every item's base unit cost (1.05 = stock costs 5% more). */
  stockCostMultiplier: 1.05,
  /** Share of walk-ins who ask for something the bar sells but has none of ("Do you have sake?"). */
  unstockedRequestChance: 0.05,
  /** How long those guests wait before leaving disappointed (s). */
  unstockedLeaveSec: 6,
  rentPeriodDays: 7,

  nightDurationSec: 60,
  /** No new walk-ins during the final seconds of the night ("last call"). */
  lastCallSec: 4,
  /** Fixed step used by tick() so automated tests are deterministic. */
  fixedStepSec: 1 / 20,

  feverStreakThreshold: 5,
  feverDurationSec: 10,
  feverTipMultiplier: 2,
  feverSpawnMultiplier: 0.8,
  /**
   * Tips are a chance, not a given: base chance per serve, +comboTipChancePerStep for every combo
   * step you're on (capped at comboTipCap steps), and a guaranteed tip during Rainbow Fever.
   * A tip is worth revenue × the guest's tipRate × tipSizeMultiplier (×2 more in Fever).
   */
  tipBaseChance: 0.25,
  comboTipChancePerStep: 0.065,
  comboTipCap: 10,
  tipSizeMultiplier: 2.5,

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

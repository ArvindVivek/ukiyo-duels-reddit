// Every number the meta loop runs on (PLAN 2.2-2.4, 3.2-3.5, 4.1, 5, 6). All are tunables set by
// the economy sim (PLAN Part 9); each says why it starts where it does.
import { MAX_LEVEL, MIN_LEVEL, type Rarity } from "../types";

// ---- levels and Gilding (PLAN 2.2, 2.3) ----------------------------------------------------------

/**
 * Coins to reach each level for a Common card: index 0 is Level 2 … 8 is Level 10. Doubling from
 * Level 4 keeps the first levels a same-day treat and Level 10 a goal. Set by tests/sim/economy.sim.ts
 * (2026-10-25): a free player earns ~1,400 Coins a day, so this curve (2× the plan's first guess)
 * gives a first Level 10 around day 13 and a Level 8 hand around day 50 (PLAN 3.5: ~10 and ~60).
 */
export const UPGRADE_COINS_COMMON: readonly number[] = [20, 50, 100, 200, 400, 800, 1_600, 3_200, 6_400];

/** Rarer cards cost more to level, so a Legendary at Level 10 is a long-term project. */
export const RARITY_COST_MULTIPLIER: Readonly<Record<Rarity, number>> = { common: 1, rare: 2, epic: 4, legendary: 8 };

/** Coins to raise a card of `rarity` to `level` (2..10), or null for a level that costs nothing. */
export function upgradeCoins(rarity: Rarity, level: number): number | null {
  if (!Number.isInteger(level) || level <= MIN_LEVEL || level > MAX_LEVEL) return null;
  return UPGRADE_COINS_COMMON[level - 2] * RARITY_COST_MULTIPLIER[rarity];
}

/** Coins to take a card from Level 1 to `level`. */
export function coinsToLevel(rarity: Rarity, level: number): number {
  let sum = 0;
  for (let l = MIN_LEVEL + 1; l <= Math.min(level, MAX_LEVEL); l++) sum += upgradeCoins(rarity, l) ?? 0;
  return sum;
}

/**
 * Gilding a card: it must be Level 6 (so a Gilded card is one you have already invested in), plus
 * a Gold Leaf (the scarce part: province starts, Great Fortunes, the weekly shop) and Coins.
 */
export const GILD_COST = { minLevel: 6, goldLeaf: 1, coins: 1_000 } as const;

// ---- getting cards (PLAN 2.4) ------------------------------------------------------------------

/** A duplicate turns into Coins, scaled by how hard it was to find. No third card currency, ever. */
export const DUPLICATE_COINS: Readonly<Record<Rarity, number>> = { common: 20, rare: 50, epic: 150, legendary: 400 };

/** The daily shop: 3 cards from your pool, refreshed each day. */
export const SHOP_CARDS_PER_DAY = 3;

/**
 * Shop prices for one card: Coins for Common and Rare, Pearls for Epic and Legendary (PLAN 2.4).
 * About 5 days of a free player's Coins for a Rare; an Epic about a week of free Pearls.
 */
export const SHOP_PRICE: Readonly<Record<Rarity, { currency: "coins" | "pearls"; amount: number }>> = {
  common: { currency: "coins", amount: 200 },
  rare: { currency: "coins", amount: 1_000 },
  epic: { currency: "pearls", amount: 60 },
  legendary: { currency: "pearls", amount: 200 },
};

// ---- fortunes (PLAN 3.3) -----------------------------------------------------------------------

export type FortuneTier = "small" | "fortune" | "great";
export const FORTUNE_TIERS: readonly FortuneTier[] = ["small", "fortune", "great"];

export interface FortuneDef {
  /** Plain name on screen. */
  name: string;
  /** Chance of this tier on a normal draw, in percent. Published on screen. */
  oddsPct: number;
  /** About this many Coins: the draw rolls ±25% around it. */
  coins: number;
  /** Cards dropped from your Road pool. */
  cards: number;
  /** A pick of three, one of them Epic or better. */
  pickOfThree: boolean;
  /** Chance of a Gold Leaf, in percent. */
  goldLeafPct: number;
}

/** Odds sum to 100. A Great is rare enough to celebrate, and the knots make sure it comes. */
export const FORTUNES: Readonly<Record<FortuneTier, FortuneDef>> = {
  small: { name: "Small Fortune", oddsPct: 62, coins: 40, cards: 0, pickOfThree: false, goldLeafPct: 0 },
  fortune: { name: "Fortune", oddsPct: 30, coins: 120, cards: 1, pickOfThree: false, goldLeafPct: 0 },
  great: { name: "Great Fortune", oddsPct: 8, coins: 300, cards: 0, pickOfThree: true, goldLeafPct: 25 },
};

/** How far a fortune's Coins may roll either side of its `coins`, so draws feel alive but fair. */
export const FORTUNE_COIN_SPREAD = 0.25;

/** Every Small Fortune ties a knot; this many make the next draw Great (bad-luck protection you can see). */
export const KNOTS_FOR_GREAT = 4;

/** Fortunes a day: the first 8 wins draw one. Brings players back daily and stops endless grinding. */
export const DAILY_FORTUNE_CAP = 8;

/** Morning Prayer: the day's first win draws this many tiers higher (Small → Fortune, Fortune → Great). */
export const MORNING_PRAYER_TIERS = 1;

/** In a pick of three, at least this many offers are Epic or Legendary. */
export const GREAT_PICK_EPIC_OR_BETTER = 1;

// ---- Honor (PLAN 3.2) --------------------------------------------------------------------------

/**
 * Honor per Road Duel. A win is worth more than a loss costs, so a player winning half their
 * matches still climbs (+2.5 a match). Floors: you never drop below your current province's start
 * (engine/content/road.ts PROVINCES[].honor).
 */
export const HONOR = { win: 30, loss: -25 } as const;

// ---- Festival Pass (PLAN 3.4, 3.5) --------------------------------------------------------------

export const FESTIVAL_PASS = {
  /** 40 tiers, free track plus premium. */
  tiers: 40,
  /** The premium track, in Pearls: about one $4.99 pack, or two months of free Pearls. */
  premiumPearls: 600,
  /** A season is one festival: 28 days, the same as the Court Rank reset. */
  seasonDays: 28,
  /**
   * Points per tier. A daily player (~10 wins and ~10 losses, plus tasks ≈ 160 points a day)
   * finishes in about 22 days: 40 × 90 = 3,600 ≈ 22 × 160.
   */
  pointsPerTier: 90,
} as const;

/** Festival Points per match (PLAN 3.5). Losses still earn, so a bad day is not wasted. */
export const FESTIVAL_POINTS = {
  win: 10,
  loss: 3,
  /** When both players bow after a match, each gets this many. */
  bothBow: 2,
} as const;

/**
 * A duel earns Festival Points and task progress only once this many turns have resolved, so
 * queueing and forfeiting at once can't farm them. A real duel almost never ends sooner (20 HP).
 */
export const MIN_TURNS_TO_COUNT = 3;

// ---- Pilgrimage (PLAN 4.1) ---------------------------------------------------------------------

export const PILGRIMAGE = {
  /** The run ends at 9 wins or 3 losses, whichever comes first. */
  maxWins: 9,
  maxLosses: 3,
  /** Entry: one free ticket a week, or Coins, or Pearls. */
  freeTicketsPerWeek: 1,
  entryCoins: 1_500,
  entryPearls: 150,
} as const;

export interface PilgrimageReward {
  coins: number;
  greatFortunes: number;
  goldLeaf: number;
  pearls: number;
}

/**
 * What a run pays at each win count (index = wins, 0..9). Rewards rise with wins; at 9 the run pays
 * a Gold Leaf, 2 Great Fortunes and Pearls (PLAN 4.1). At 3 wins it returns about the Coin entry.
 */
export const PILGRIMAGE_REWARDS: readonly PilgrimageReward[] = [
  { coins: 200, greatFortunes: 0, goldLeaf: 0, pearls: 0 },
  { coins: 400, greatFortunes: 0, goldLeaf: 0, pearls: 0 },
  { coins: 700, greatFortunes: 0, goldLeaf: 0, pearls: 0 },
  { coins: 1_000, greatFortunes: 0, goldLeaf: 0, pearls: 0 },
  { coins: 1_300, greatFortunes: 0, goldLeaf: 0, pearls: 10 },
  { coins: 1_600, greatFortunes: 1, goldLeaf: 0, pearls: 10 },
  { coins: 2_000, greatFortunes: 1, goldLeaf: 0, pearls: 20 },
  { coins: 2_400, greatFortunes: 1, goldLeaf: 0, pearls: 30 },
  { coins: 2_800, greatFortunes: 1, goldLeaf: 0, pearls: 40 },
  { coins: 3_500, greatFortunes: 2, goldLeaf: 1, pearls: 100 },
];

/**
 * Cosmetics a Pilgrimage run keeps on reaching these wins, cumulative (a 7-win run keeps all three
 * below it). One every two wins past 3, so a run that beats the Coin entry already shows for it.
 */
export const PILGRIMAGE_COSMETICS: Readonly<Record<number, string>> = { 3: "call-bravo", 5: "kamon-crane", 7: "ko-gold", 9: "mask-oni" };

// ---- tasks and the week (PLAN 3.4) -----------------------------------------------------------------

export const DAILY_TASKS = {
  /** Three a day: enough for a session's goals, few enough to finish. */
  count: 3,
  /** One free reroll a day, for a task that does not fit how you play. */
  freeRerolls: 1,
} as const;

export const WEEKLY_TASKS = {
  count: 5,
  /** Finishing the weekly set gives this many free Pilgrimage tickets. */
  pilgrimageTickets: 1,
} as const;

/** One Gold Leaf a week in the shop, for Pearls only: the paid path to Gilding is slow on purpose. */
export const WEEKLY_GOLD_LEAF_PEARLS = 300;

// ---- Coins and Pearls (PLAN 4.1, 6) ------------------------------------------------------------

/** Coins per win in the draft modes (Pick of Three, Give and Take). */
export const DRAFT_WIN_COINS = 10;

/** About this many free Pearls a day from tasks, Road stations and the pass, so free players see the store. */
export const FREE_PEARLS_PER_DAY = 10;

/**
 * Real-money purchases are designed now and switched OFF until the owner signs off the age gate,
 * refunds, receipts and terms (PLAN 6). Nothing random is ever for sale, on or off.
 */
export const PURCHASES_ENABLED = false;

export interface PearlPack {
  id: string;
  pearls: number;
  /** US cents, so prices never meet floating point. */
  priceCents: number;
}

/** Bigger packs give more Pearls per dollar (100 → 130 per $1 at the top), the usual and expected curve. */
export const PEARL_PACKS: readonly PearlPack[] = [
  { id: "pearls-100", pearls: 100, priceCents: 99 },
  { id: "pearls-550", pearls: 550, priceCents: 499 },
  { id: "pearls-1200", pearls: 1_200, priceCents: 999 },
  { id: "pearls-2500", pearls: 2_500, priceCents: 1_999 },
  { id: "pearls-6500", pearls: 6_500, priceCents: 4_999 },
];

export interface CoinBundle {
  id: string;
  pearls: number;
  coins: number;
}

/** Pearls → Coins at a flat 10 per Pearl (100 Pearls → 1,000 Coins), so no bundle is a trick. */
export const COIN_BUNDLES: readonly CoinBundle[] = [
  { id: "coins-1000", pearls: 100, coins: 1_000 },
  { id: "coins-5000", pearls: 500, coins: 5_000 },
  { id: "coins-10000", pearls: 1_000, coins: 10_000 },
];

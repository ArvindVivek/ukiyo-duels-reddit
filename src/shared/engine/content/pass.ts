// The Festival Pass (PLAN 3.4, 3.5): seasons of FESTIVAL_PASS.seasonDays days, each named after a
// festival, with FESTIVAL_PASS.tiers tiers that each pay a free reward and a premium one. Pure: the
// season is a function of the clock and the tiers are fixed tables.
import type { CardId } from "../types";
import { COSMETICS, EMOTES } from "./cosmetics";
import { FESTIVAL_PASS } from "./economy";

/** The festivals in turn, one a season. */
export const FESTIVALS = ["Tanabata", "Obon", "Gion", "Snow Lantern"] as const;

/**
 * Season 1 starts Monday 2026-10-19 00:00 UTC. A Monday, and 28 days is exactly 4 weeks, so a
 * season never splits a week of weekly tasks.
 */
export const SEASON_EPOCH_MS = Date.UTC(2026, 9, 19);

const DAY_MS = 86_400_000;
const SEASON_MS = FESTIVAL_PASS.seasonDays * DAY_MS;

export interface Season {
  /** 0 for the first season. */
  index: number;
  /** "2026-s01": the year the season starts, then its number within that year. */
  id: string;
  festival: (typeof FESTIVALS)[number];
  startsAt: number;
  endsAt: number;
}

const yearOf = (ms: number) => new Date(ms).getUTCFullYear();

/** The season running at `ms` (the first one for any time before it). */
export function seasonAt(ms: number): Season {
  const index = Math.max(0, Math.floor((ms - SEASON_EPOCH_MS) / SEASON_MS));
  const startsAt = SEASON_EPOCH_MS + index * SEASON_MS;
  let n = 1;
  while (n <= index && yearOf(startsAt - n * SEASON_MS) === yearOf(startsAt)) n++;
  return {
    index,
    id: `${yearOf(startsAt)}-s${String(n).padStart(2, "0")}`,
    festival: FESTIVALS[index % FESTIVALS.length],
    startsAt,
    endsAt: startsAt + SEASON_MS,
  };
}

/** server/metaTypes.ts Reward, narrowed to what a tier pays. */
export interface PassReward {
  coins?: number;
  pearls?: number;
  goldLeaf?: number;
  cosmetic?: string;
  card?: CardId;
}

export interface PassTier {
  tier: number;
  /** Total Festival Points needed. */
  points: number;
  free: PassReward;
  premium: PassReward;
}

/** Every look whose source is the pass, in catalog order: one per 4th premium tier (10 for 40 tiers). */
export const PASS_COSMETICS: readonly string[] = [...COSMETICS, ...EMOTES].filter((c) => c.source === "pass").map((c) => c.id);

/** A premium look the player already owns (a second season) pays this many Pearls instead, so the tier still pays. */
export const PASS_DUPLICATE_PEARLS = 20;

/**
 * Free: Coins most tiers (100, then 150 past the halfway mark), 10 Pearls every 5th tier, and a
 * bigger last tier. Over a season that is 4,500 Coins and 90 Pearls: about 3 days of a free
 * player's Coins and a fair share of FREE_PEARLS_PER_DAY.
 * Premium (FESTIVAL_PASS.premiumPearls): a look every 4th tier, Coins on odd tiers and Pearls on the
 * rest, and the season's one Gold Leaf at the top. It pays back about 4,000 Coins and 100 Pearls,
 * most of its price, so the Pearls buy the looks rather than an edge.
 */
function tierRewards(tier: number): { free: PassReward; premium: PassReward } {
  const last = tier === FESTIVAL_PASS.tiers;
  const free: PassReward = last ? { coins: 500, pearls: 20 } : tier % 5 === 0 ? { pearls: 10 } : { coins: tier <= FESTIVAL_PASS.tiers / 2 ? 100 : 150 };
  const look = tier % 4 === 0 ? PASS_COSMETICS[tier / 4 - 1] : undefined;
  const premium: PassReward = look ? { cosmetic: look } : tier % 2 === 1 ? { coins: 200 } : { pearls: 10 };
  if (last) premium.goldLeaf = 1;
  return { free, premium };
}

export const PASS_TIERS: readonly PassTier[] = Array.from({ length: FESTIVAL_PASS.tiers }, (_, i) => ({
  tier: i + 1,
  points: (i + 1) * FESTIVAL_PASS.pointsPerTier,
  ...tierRewards(i + 1),
}));

/** The highest tier `points` reach, 0 before the first. */
export function tierFor(points: number): number {
  return Math.max(0, Math.min(FESTIVAL_PASS.tiers, Math.floor(points / FESTIVAL_PASS.pointsPerTier)));
}

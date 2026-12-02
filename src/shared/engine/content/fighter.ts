// The fighter's own level (docs/design/PROGRESSION.md): XP from duels raises it from 1 to 10. Every
// level pays Coins and adds 1 to the fighter's health (from 20 at Level 1 to 29 at Level 10, with
// Level 6 hitting exactly 25 health). Numbers are tuned against the real player matrix (e.g. Arvee,
// who reached Level 3 with a Level 6 Sickle and Level 4 Gauntlets) and verified by
// tests/sim/progression.sim.ts and economy.sim.ts.
//
// Tuning (owner rebalance): each fighter level up now adds 1 health so player progression stays
// satisfying and keeps pace with card upgrades. At Level 6 (tournament standard), health is 25.
// A whole player one level up (cards + fighter) wins 61-68 %. Length stays tightly bounded: Road
// duels keep a median of ~2.2 min and p95 4.5 min.

/** The fighter level a new player starts on. */
export const MIN_FIGHTER_LEVEL = 1;
/** Ten levels, like the cards: health tops out at 29 (34 with the Ox Charm). */
export const MAX_FIGHTER_LEVEL = 10;

/** Fighter levels per point of health: every level above 1 adds 1 health. */
export const FIGHTER_LEVELS_PER_HEALTH = 1;

/**
 * XP to reach each fighter level: index 0 is Level 2 … 8 is Level 10 (7,300 in all). Level 2 comes in
 * the first sitting (3 wins), Level 10 after about two and a half weeks of 10 wins a day (economy.sim:
 * day 18).
 */
export const FIGHTER_XP: readonly number[] = [80, 160, 280, 440, 640, 900, 1_200, 1_600, 2_000];

/**
 * XP for one duel that counts (economy.ts MIN_TURNS_TO_COUNT turns played): a loss still pays, so a
 * player on a losing run keeps moving. Friendly and practice duels pay none.
 */
export const DUEL_XP = { win: 30, loss: 12 } as const;

/** Coins each fighter level pays when it is reached, so a level up is an event: 100 at Level 2 … 900 at 10. */
export function fighterLevelCoins(level: number): number {
  return level > MIN_FIGHTER_LEVEL && level <= MAX_FIGHTER_LEVEL ? 100 * (level - 1) : 0;
}

/** Total XP to stand at `level` (0 at Level 1). */
export function xpToFighterLevel(level: number): number {
  let sum = 0;
  for (let l = MIN_FIGHTER_LEVEL + 1; l <= Math.min(level, MAX_FIGHTER_LEVEL); l++) sum += FIGHTER_XP[l - 2];
  return sum;
}

export interface FighterProgress {
  level: number;
  /** XP into the current level. */
  into: number;
  /** XP the next level needs in all, or null at the top. */
  need: number | null;
}

/** Where `xp` stands: the level, and how far into the next one. Junk reads as 0 XP. */
export function fighterProgress(xp: number): FighterProgress {
  let left = Number.isFinite(xp) ? Math.max(0, Math.trunc(xp)) : 0;
  let level = MIN_FIGHTER_LEVEL;
  while (level < MAX_FIGHTER_LEVEL && left >= FIGHTER_XP[level - 1]) left -= FIGHTER_XP[level++ - 1];
  if (level < MAX_FIGHTER_LEVEL) return { level, into: left, need: FIGHTER_XP[level - 1] };
  return { level, into: 0, need: null };
}

export function fighterLevel(xp: number): number {
  return fighterProgress(xp).level;
}

/** Health a fighter level adds on top of the base 20: 0 at Level 1, 1 at Level 2, 5 at Level 6, up to 9 at Level 10. */
export function fighterHealth(level: number | undefined): number {
  if (level === undefined || !Number.isFinite(level)) return 0;
  const l = Math.max(MIN_FIGHTER_LEVEL, Math.min(MAX_FIGHTER_LEVEL, Math.trunc(level)));
  return l - MIN_FIGHTER_LEVEL;
}

/** XP one duel pays: none unless it counted, and none for a friendly or practice duel. */
export function duelXp(mode: string, won: boolean, counted: boolean): number {
  if (!counted || mode === "friendly" || mode === "practice") return 0;
  return won ? DUEL_XP.win : DUEL_XP.loss;
}

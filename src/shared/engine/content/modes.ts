// The rules each mode plays under (PLAN 1.2, 4.1). The server copies one into MatchConfig.rules;
// the length sim (tests/sim/length.sim.ts) checks the timers keep a median match near 2.5 min.
import type { MatchRules, ModeId } from "../types";

/** Tournament level for fair / non-ranked duels (owner: level 6 with Gild and 25 health). */
export const TOURNAMENT_LEVEL = 6;
/** The health bonus that makes 25 (BASE_HP 20 + 5): a forced fighter-level health for every seat. */
export const TOURNAMENT_HP_BONUS = 5;

/** Turn 1 includes reading the opponent's whole hand, so it gets longer than the rest. */
const FIRST_PICK_MS = 20_000;
/** Long enough to read the rests and decide, short enough that a match stays near 2.5 min. */
const PICK_MS = 12_000;
/** The versus screen: both hands shown before turn 1. */
const VERSUS_MS = 6_000;
/** Three moves made by the AI for a player who let the clock run out, over the match, forfeit it for inactivity. */
const TIMEOUT_FORFEIT = 3;

/** Ranked Road Duels play what players actually own (fighter level & health, card levels & Gilding). */
const owned: MatchRules = {
  draft: null,
  forceLevel: null,
  gildAll: false,
  forceHp: null,
  firstPickMs: FIRST_PICK_MS,
  pickMs: PICK_MS,
  draftPickMs: 0,
  versusMs: VERSUS_MS,
  timeoutForfeit: TIMEOUT_FORFEIT,
};

/**
 * All non-ranked modes (friendly, festival events, pilgrimage, drafts, practice) standardize to
 * tournament level: cards at Level 6, all Gilded, 25 health for both seats so the fight is even.
 */
const tournament: MatchRules = {
  ...owned,
  forceLevel: TOURNAMENT_LEVEL,
  gildAll: true,
  forceHp: TOURNAMENT_HP_BONUS,
};

export const MODE_RULES: Readonly<Record<ModeId, MatchRules>> = {
  road: owned,
  // Pick of Three drafts privately: 20 s to weigh three cards.
  pick3: { ...tournament, draft: "pick3", draftPickMs: 20_000 },
  // Give and Take is open and one card at a time: 15 s keeps the 6 pairs moving.
  "give-take": { ...tournament, draft: "give-take", draftPickMs: 15_000 },
  // A run drafts its hand once (server/pilgrimage.ts), then every duel plays that hand: no draft in the match.
  pilgrimage: tournament,
  // Events, Friendly and Practice all play at tournament standard.
  event: tournament,
  friendly: tournament,
  practice: tournament,
};

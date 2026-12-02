// Every knob the daily layer adds on top of the vendored engine, in one place. The engine's own
// balance numbers (card values, health, dice) are never touched; only these are tuned, by
// `npm run sim` (tests/sim/daily.sim.ts). Results: docs/BALANCE.md.

/**
 * How loosely Today's Rival plays (engine policy `chooseAction` temperature: the size of the noise
 * added to each move's score). The source's bots run from 6 (loose) to 1.5 (sharp). Set from the sim
 * so a typical player wins about half the time against both rival kinds: see docs/BALANCE.md.
 */
export const RIVAL_TEMPERATURE = 2.5;

/**
 * How much the rival looks one turn ahead (0 = never, 1 = only). The engine's own bots use 0.6 when
 * sharp. Kept at 0 here: the sim found the rival hands too strong with it on, and a plain-policy
 * rival is also far cheaper for the server to replay on every move.
 */
export const RIVAL_LOOKAHEAD = 0;

/**
 * The sim's stand-in for a typical person: the same policy, no lookahead, with this much noise. A
 * person reads the cards well but misjudges timing (when to heal, when to save an ability), which
 * is roughly what temperature 2.5 does to the policy's choices.
 */
export const TYPICAL_PLAYER_TEMPERATURE = 2.5;

/**
 * Score (one ranked try a day). A win always beats a loss: the smallest win (1,000) is above the
 * biggest loss a 20-turn fight allows (about 60 damage × 10). Among wins, health left matters most
 * (40 a point, up to about 1,200), then speed (25 a turn saved, up to 475), so a clean, quick win
 * tops the board and two players with the same hand still split on how well they played it.
 */
export const SCORE = {
  winBase: 1000,
  perHealthLeft: 40,
  perTurnSaved: 25,
  perDamageOnLoss: 10,
} as const;

/**
 * A rival must leave a typical player inside this win-rate band: a house rival outside it rerolls
 * the day's seed; a community hand outside it is passed over for the next-best winning hand.
 */
export const FAIR_BAND = { min: 0.25, max: 0.85 } as const;

/**
 * Typical players sampled per fairness check. 40 keeps the estimate within about ±8 points (one
 * standard error at 50%) while the whole check stays near 20 ms on the server, once a day.
 */
export const FAIR_SAMPLE = 40;

/** How many of yesterday's top winning hands the rollover tries before it falls back to the house hand. */
export const COMMUNITY_CANDIDATES = 5;

/** How many rerolls a day may try before it keeps its last seed (never reached in the sim). */
export const MAX_REROLLS = 6;

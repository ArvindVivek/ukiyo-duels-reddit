// Court Ranks (PLAN 3.2, Endgame): a Glicko-2 rated ladder for players at Kyoto, reset every
// Festival season. engine/court.ts does the maths; these are its tunables, each with why it is set
// where it is. The season is pass.ts seasonAt, so the ladder and the Festival Pass turn over together.
import { PROVINCES } from "./road";

export const COURT = {
  /** Glicko-2's own default: the middle of the familiar scale, so a new player reads as average. */
  startRating: 1500,
  /** Glicko-2's default for an unknown player: big, so the first duels move a rating far and fast. */
  startRd: 350,
  /** Glicko-2's default volatility, for a player whose form is steady. */
  startVolatility: 0.06,
  /** Inside Glickman's 0.3 to 1.2; 0.5 keeps volatility from swinging on a lucky streak in a dice game. */
  tau: 0.5,
  /**
   * The lowest RD a rating settles at. Each duel narrows RD until volatility holds it, about 61 at
   * the start volatility; a player whose volatility sinks would go on narrowing, and with no idle
   * growth (a period is one duel, rated only when played) their rating would all but freeze. At 60
   * a win against an equal still moves it about 10 points.
   */
  rdFloor: 60,
  /** Duels before you get a rank and a place on the board: by then RD is down from 350 to about 150. */
  placementGames: 5,
  /** The top 1,000 (PLAN 3.2): enough to be a goal at Kyoto, small enough to read in one request. */
  boardSize: 1_000,
} as const;

/**
 * A bot opponent is a fixed, well-known 1500: the AI plays one policy at every level, so it is an
 * average Kyoto opponent, and an RD of 80 says we know that well (a bot never gets a rating of its
 * own). Only the human's row moves.
 */
export const BOT_COURT_RATING = 1500;
export const BOT_COURT_RD = 80;

/** Honor that enters Kyoto, the end of the Road: a duel is rated only for a seat at or past it. */
export const COURT_MIN_HONOR = PROVINCES[9].honor;

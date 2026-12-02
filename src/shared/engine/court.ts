// Glicko-2 (Glickman, "Example of the Glicko-2 system", 2012) for Court Ranks. Pure: `glicko2` is
// the paper's algorithm for one rating period, step by step; `rateDuel` rates one Court duel as its
// own period and keeps RD at the floor (content/court.ts). The constants live in content/court.ts.
import { COURT } from "./content/court";

/** A rating on the familiar scale: rating 1500 is average, RD is how unsure we are, vol how erratic. */
export interface Glicko {
  rating: number;
  rd: number;
  vol: number;
}

export interface GlickoGame {
  opponent: { rating: number; rd: number };
  /** 1 a win, 0.5 a draw, 0 a loss. */
  score: number;
}

/** Glicko-2's scale factor between the familiar scale and its own (step 2). */
const SCALE = 173.7178;
/** The paper's convergence tolerance for the volatility (step 5). */
const EPSILON = 0.000001;

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const expected = (mu: number, muJ: number, phiJ: number) => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

/** The player's rating after one period of `games`, by the paper's steps 2 to 8. */
export function glicko2(player: Glicko, games: readonly GlickoGame[], tau: number = COURT.tau): Glicko {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const sigma = player.vol;
  // Step 6 alone: a period without games only widens RD.
  if (games.length === 0) return { rating: player.rating, rd: Math.sqrt(phi * phi + sigma * sigma) * SCALE, vol: sigma };

  // Steps 3 and 4: the estimated variance v and the improvement delta.
  let vInv = 0;
  let sum = 0;
  for (const game of games) {
    const muJ = (game.opponent.rating - 1500) / SCALE;
    const phiJ = game.opponent.rd / SCALE;
    const e = expected(mu, muJ, phiJ);
    vInv += g(phiJ) * g(phiJ) * e * (1 - e);
    sum += g(phiJ) * (game.score - e);
  }
  const v = 1 / vInv;
  const delta = v * sum;

  // Step 5: the new volatility, by the Illinois algorithm.
  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    const d = phi * phi + v + ex;
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (tau * tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * tau) < 0) k++;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > EPSILON) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  const vol = Math.exp(A / 2);

  // Steps 6 to 8: widen RD by the new volatility, then narrow it by the games and move the rating.
  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * sum;
  return { rating: SCALE * muNew + 1500, rd: SCALE * phiNew, vol };
}

/** A new player's rating, and every player's when a season starts. */
export const COURT_START: Glicko = { rating: COURT.startRating, rd: COURT.startRd, vol: COURT.startVolatility };

/**
 * One Court duel, rated as its own period (ratings are updated as each duel settles, not in
 * batches). The engine always names a winner (a turn-cap tie goes to a coin flip), so the score is
 * a plain win or loss. RD never drops below COURT.rdFloor, so a busy player's rating keeps moving.
 */
export function rateDuel(player: Glicko, opponent: { rating: number; rd: number }, won: boolean): Glicko {
  const next = glicko2(player, [{ opponent, score: won ? 1 : 0 }]);
  return { ...next, rd: Math.max(COURT.rdFloor, next.rd) };
}

/** Whether a player with this many rated duels this season has finished placement. */
export const isPlaced = (games: number) => games >= COURT.placementGames;

/** The rating as shown and ranked: rounded to a whole number. */
export const shownRating = (rating: number) => Math.round(rating);

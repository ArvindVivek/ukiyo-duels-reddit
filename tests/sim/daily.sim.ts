// The daily balance sim (`npm run sim`). It checks the pair draft three ways:
//   (1) pairs: for every pair in PAIR_TABLE, how much taking one option over the other moves the
//       chooser's win rate, over many days, both rival temperatures and lookaheads, and the rest of
//       the draft split at random or by the auto-pick (common random numbers: same dice both ways);
//   (2) seat: whether choosing first (rounds 1, 3, 5) is an edge, with both seats drafting alike;
//   (3) days: over 365 day seeds, typical players (the engine's auto-pick, then the engine policy at
//       a human-like temperature, see tuning.ts) and random pickers against Today's Rival, fight
//       length and scores, and the day rerolls, checked against the committed table.
// SIM_WRITE=1 rewrites docs/BALANCE.md and src/shared/daily/rerolls.ts. SIM_TEMP / SIM_LOOK /
// SIM_PLAYER_TEMP / SIM_DAYS / SIM_PAIR_N override the knobs for exploring; assertions run only on
// the defaults.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyDraftPick, autoChoice, draftHands, giveTakeChooser, type DraftState } from '../../src/shared/engine/draft';
import { seededRng, type Rng } from '../../src/shared/engine/rng';
import type { CardId } from '../../src/shared/engine/types';
import { MAX_TURNS } from '../../src/shared/engine/turns';
import { addDays, baseSeed, DAY_ONE } from '../../src/shared/daily/day';
import { isFair, typicalRun, typicalRuns, winRate, type Drafter, type TypicalRun } from '../../src/shared/daily/fair';
import { dailyDraft, kindOfCard, PAIR_MAX_EDGE, PAIR_TABLE, type PairSpec } from '../../src/shared/daily/pairs';
import { DAY_REROLLS } from '../../src/shared/daily/rerolls';
import type { RivalPolicy } from '../../src/shared/daily/run';
import { scoreRun } from '../../src/shared/daily/score';
import {
  FAIR_BAND,
  FAIR_SAMPLE,
  MAX_REROLLS,
  RIVAL_LOOKAHEAD,
  RIVAL_TEMPERATURE,
  TYPICAL_PLAYER_TEMPERATURE,
} from '../../src/shared/daily/tuning';
import { duel } from './duel';

const env = (k: string, d: number) => (process.env[k] ? Number(process.env[k]) : d);
const POLICY: RivalPolicy = { temperature: env('SIM_TEMP', RIVAL_TEMPERATURE), lookahead: env('SIM_LOOK', RIVAL_LOOKAHEAD) };
const PLAYER_TEMP = env('SIM_PLAYER_TEMP', TYPICAL_PLAYER_TEMPERATURE);
const DAYS = env('SIM_DAYS', 365);
/** Fights per pair and option. 6,000 keeps one standard error near 1 point, well inside the 4-point limit. */
const PAIR_N = env('SIM_PAIR_N', 6000);
/** Fights per day and orientation in the seat check. */
const SEAT_FIGHTS = 20;
const EXPLORING = ['SIM_TEMP', 'SIM_LOOK', 'SIM_PLAYER_TEMP', 'SIM_DAYS', 'SIM_PAIR_N'].some((k) => process.env[k]);
/** Player skill spread in the pair check: sharp, typical and loose. */
const TEMPS = [1.5, 2.5, 4] as const;
/** Rival lookahead in the pair check: the live rival (0) and the engine's sharp bots (0.6). */
const LOOKS = [0, 0.6] as const;

const seedOf = (date: string, k: number) => (k > 0 ? `${baseSeed(date)}:r${k}` : baseSeed(date));
const pick = <T,>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const f2 = (x: number) => `${Math.round(x * 100)}%`;
const pts = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`;
const ids = (h: ReturnType<typeof draftHands>['a']): CardId[] => h.map((c) => c?.id ?? '');

function histogram(rates: number[]): string {
  const bins = Array.from({ length: 10 }, () => 0);
  for (const r of rates) bins[Math.min(9, Math.floor(r * 10))]++;
  return bins.map((n, i) => `| ${i * 10}-${i === 9 ? 100 : i * 10 + 9}% | ${n} |`).join('\n');
}

/** Plays a give-take draft to the end; `choose` answers for whichever seat chooses the round. */
function playDraft(d: DraftState, choose: (d: DraftState, round: number) => number): DraftState {
  for (let round = d.round; round <= d.offers.a.length; round++) {
    const res = applyDraftPick(d, giveTakeChooser(round), choose(d, round));
    if (res.error) throw new Error(res.error);
    d = res.draft;
  }
  return d;
}

/**
 * One context for a pair: a day's draft with the pair placed in a round of its kind (or in place of
 * a card round when the day has none of that kind, keeping a weapon round), the other rounds split
 * at random or by the auto-pick. Returns the win for seat a when it ends up with `mine`.
 */
function pairTrial(p: PairSpec, s: number, mine: CardId): boolean {
  const r = seededRng('pair-check', p.ids[0], p.ids[1], s);
  const base = dailyDraft(`pair-check:${s}`);
  const pairs = base.offers.a.map((x) => [...x]);
  const kinds = pairs.map((x) => kindOfCard(x[0]));
  const already = pairs.findIndex((x) => x.includes(p.ids[0]));
  const same = kinds.flatMap((k, i) => (k === p.kind ? [i] : []));
  const weapons = kinds.filter((k) => k === 'weapon').length;
  const open = kinds.flatMap((k, i) => (k !== 'ability' && (k !== 'weapon' || weapons > 1) ? [i] : []));
  const at = already >= 0 ? already : same.length ? pick(r, same) : pick(r, open);
  pairs[at] = r() < 0.5 ? [p.ids[0], p.ids[1]] : [p.ids[1], p.ids[0]];
  const auto = r() < 0.5;
  const splits = pairs.map(() => (r() < 0.5 ? 0 : 1));
  const opts = { fightSeed: `pair-check:${s}`, who: 'p', youTemp: pick(r, TEMPS), rivalTemp: pick(r, TEMPS), rivalLook: pick(r, LOOKS) };
  const draft = playDraft({ ...base, offers: { a: pairs, b: pairs } }, (d, round) => {
    const seat = giveTakeChooser(round);
    if (round - 1 === at) {
      const want = seat === 'a' ? mine : pairs[at].find((c) => c !== mine)!;
      return pairs[at].indexOf(want);
    }
    return auto ? autoChoice(d, seat) : splits[round - 1];
  });
  const hands = draftHands(draft);
  return duel(ids(hands.a), ids(hands.b), opts).won;
}

/** Win-rate change for the chooser from taking ids[0] over ids[1]. */
function pairDelta(p: PairSpec): number {
  let d = 0;
  for (let s = 0; s < PAIR_N; s++) d += Number(pairTrial(p, s, p.ids[0])) - Number(pairTrial(p, s, p.ids[1]));
  return d / PAIR_N;
}

/** The first chooser's win rate when both seats draft by the same rule and play the same way. */
function seatRate(drafter: (d: DraftState, seat: 'a' | 'b', seed: string) => number): number {
  let firstWins = 0;
  let n = 0;
  for (let i = 0; i < DAYS; i++) {
    const seed = baseSeed(addDays(DAY_ONE, i));
    const hands = draftHands(playDraft(dailyDraft(seed), (d, round) => drafter(d, giveTakeChooser(round), `${seed}:${round}`)));
    const a = ids(hands.a);
    const b = ids(hands.b);
    for (let j = 0; j < SEAT_FIGHTS; j++) {
      const o = { fightSeed: `${seed}:seat:${j}`, who: 'p', youTemp: PLAYER_TEMP, rivalTemp: PLAYER_TEMP };
      firstWins += Number(duel(a, b, o).won) + Number(!duel(b, a, o).won);
      n += 2;
    }
  }
  return firstWins / n;
}

/** A player who picks either card at random: the floor a fair draft must not punish too hard. */
const randomDrafter = (seed: string, i: number): Drafter => {
  const rng = seededRng(seed, 'random-picker', i);
  return () => (rng() < 0.5 ? 0 : 1);
};

const results = {
  pairs: [] as { p: PairSpec; delta: number }[],
  seatAuto: 0,
  seatRandom: 0,
};

describe('pair draft balance', () => {
  it('(1) gives no pair a clearly better option', async () => {
    for (const p of PAIR_TABLE) {
      results.pairs.push({ p, delta: pairDelta(p) });
      // Yield between pairs: a minute-long synchronous loop starves vitest's worker RPC, which then
      // reports "Timeout calling onTaskUpdate" and fails the run.
      await new Promise((resolve) => setImmediate(resolve));
    }
    console.log(results.pairs.map(({ p, delta }) => `${p.ids.join('/')} ${pts(delta)}`).join('\n'));
    if (EXPLORING) return;
    for (const { p, delta } of results.pairs) expect(Math.abs(delta), p.ids.join('/')).toBeLessThanOrEqual(PAIR_MAX_EDGE);
  });

  it('(2) gives the first chooser no real edge', () => {
    results.seatAuto = seatRate((d, seat) => autoChoice(d, seat));
    results.seatRandom = seatRate((_d, _seat, key) => (seededRng(key, 'seat')() < 0.5 ? 0 : 1));
    console.log(`first chooser wins: auto-pick ${f2(results.seatAuto)}, random ${f2(results.seatRandom)}`);
    if (EXPLORING) return;
    expect(Math.abs(results.seatAuto - 0.5)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(results.seatRandom - 0.5)).toBeLessThanOrEqual(0.05);
  });

  it('(3) keeps a typical player a little ahead of the rival every day', () => {
    const rerolls: Record<string, number> = {};
    const typical: TypicalRun[][] = [];
    const random: TypicalRun[][] = [];
    const runs = (seed: string) => typicalRuns(seed, POLICY, PLAYER_TEMP);

    for (let d = 0; d < DAYS; d++) {
      const date = addDays(DAY_ONE, d);
      let k = 0;
      let seed = seedOf(date, 0);
      let t = runs(seed);
      while (!isFair(winRate(t)) && k < MAX_REROLLS) {
        k++;
        seed = seedOf(date, k);
        t = runs(seed);
      }
      if (k > 0) rerolls[date] = k;
      typical.push(t);
      random.push(Array.from({ length: FAIR_SAMPLE }, (_, i) => typicalRun(seed, `r${i}`, randomDrafter(seed, i), POLICY, PLAYER_TEMP)));
    }

    const typRates = typical.map(winRate);
    const rndRates = random.map(winRate);
    const all = typical.flat();
    const turns = all.map((r) => r.turns);
    const winScores = all.filter((r) => r.won).map((r) => scoreRun(r).total);
    const lossScores = all.filter((r) => !r.won).map((r) => scoreRun(r).total);
    const worst = results.pairs.reduce((w, x) => (Math.abs(x.delta) > Math.abs(w.delta) ? x : w), results.pairs[0]);

    const lines = [
      `knobs: rival temperature ${POLICY.temperature}, lookahead ${POLICY.lookahead}; typical player temperature ${PLAYER_TEMP}; ${FAIR_SAMPLE} players per day`,
      `(1) pairs: ${results.pairs.length} checked at ${PAIR_N} fights per option; worst ${worst.p.ids.join('/')} ${pts(worst.delta)} points (limit ${PAIR_MAX_EDGE * 100})`,
      `(2) first chooser wins: ${f2(results.seatAuto)} when both seats auto-pick, ${f2(results.seatRandom)} when both pick at random`,
      `(3) typical player vs the rival, ${DAYS} days: mean ${f2(mean(typRates))}, min ${f2(Math.min(...typRates))}, max ${f2(Math.max(...typRates))}; days rerolled ${Object.keys(rerolls).length}`,
      `    random picker vs the rival: mean ${f2(mean(rndRates))}, min ${f2(Math.min(...rndRates))}, max ${f2(Math.max(...rndRates))}`,
      `(4) turns per duel: median ${pct(turns, 0.5)}, p90 ${pct(turns, 0.9)} (cap ${MAX_TURNS})`,
      `(5) scores: wins p10 ${pct(winScores, 0.1)}, median ${pct(winScores, 0.5)}, p90 ${pct(winScores, 0.9)}, max ${Math.max(...winScores)}; losses median ${pct(lossScores, 0.5)}, max ${Math.max(...lossScores)}`,
    ];
    console.log(`${lines.join('\n')}\nrerolls: ${JSON.stringify(rerolls)}`);

    if (process.env.SIM_WRITE) {
      writeFileSync(fileURLToPath(new URL('../../docs/BALANCE.md', import.meta.url)), balanceDoc(lines, typRates, rndRates));
      const table = Object.entries(rerolls).map(([d, k]) => `  '${d}': ${k},`).join('\n');
      writeFileSync(
        fileURLToPath(new URL('../../src/shared/daily/rerolls.ts', import.meta.url)),
        `// Generated by \`SIM_WRITE=1 npm run sim\` (tests/sim/daily.sim.ts); do not edit by hand.
// A day listed here plays seed \`ukiyo-daily:<date>:r<k>\`, because every earlier seed's pair draft
// left a typical player outside FAIR_BAND against the rival. Days past the table play their base seed.
export const DAY_REROLLS: Readonly<Record<string, number>> = {
${table}
};
`,
      );
    }

    if (EXPLORING) return;
    expect(rerolls).toEqual(DAY_REROLLS);
    expect(Math.min(...typRates)).toBeGreaterThanOrEqual(FAIR_BAND.min);
    expect(Math.max(...typRates)).toBeLessThanOrEqual(FAIR_BAND.max);
    expect(mean(typRates)).toBeGreaterThanOrEqual(0.5);
    expect(mean(typRates)).toBeLessThanOrEqual(0.58);
    expect(mean(rndRates)).toBeGreaterThanOrEqual(0.35);
    expect(pct(turns, 0.5)).toBeGreaterThanOrEqual(6);
    expect(pct(turns, 0.5)).toBeLessThanOrEqual(9);
  });
});

function balanceDoc(lines: string[], typRates: number[], rndRates: number[]): string {
  const pairRows = results.pairs
    .map(({ p, delta }) => `| ${p.kind} | ${p.ids[0]} or ${p.ids[1]} | ${pts(delta)} | ${p.why} |`)
    .join('\n');
  return `# Balance (daily layer)

Written by \`SIM_WRITE=1 npm run sim\` (tests/sim/daily.sim.ts). The vendored engine's numbers are
never changed; only the pairs in \`src/shared/daily/pairs.ts\`, the knobs in
\`src/shared/daily/tuning.ts\` and the reroll table in \`src/shared/daily/rerolls.ts\` are tuned here.

## The draft

Each day shows six pairs, every one open from the start: four card pairs and then two ability
pairs. At least two card pairs are weapons, and a day never has two shield or two heal pairs: a
like-for-like split gives the rival the same guard and heal you get, and days with two of those
stalled (median 11 turns, 30% of fights at the 20-turn cap, against a median of 7 now). A pair is always like for like: two weapons, two shields, two
heals or two abilities. You choose in rounds 1, 3 and 5 and the rival in rounds 2, 4 and 6. The
chooser keeps one card and the other side gets the other, so every pair is split and both hands end
with four cards and two abilities.

## What other draft games taught us

We read how Clash Royale's Draft Challenge and "I cut, you choose" games handle a pick-one-of-two
draft:

- Clash Royale's Draft Challenge works the same way: two cards per round, you keep one and your
  opponent gets the other. Its pairs are drawn at random from all cards, and Supercell does not
  publish any balancing of the pairs. Player guides describe the result: some rounds have an
  obvious pick, and the advice is to take the stronger card and deny the opponent.
- The tips players share for that mode are the levers that make a pair a real choice: a cheap,
  quick card against a big, slow one; a plain card against one with a side effect; what fits your
  deck; and what the other card does for your opponent.
- "I cut, you choose" is fair because the split has to be close enough that either half is
  acceptable. A pair works the same way: if one card is plainly better, the round is not a choice.

So here: pairs are fixed, not random, and like for like, so every round asks one question
(this weapon or that weapon). Each pair trades size against wait (block 5 and rest 1 against block
8 and rest 4), or a plain card against a perk. Every pair is measured, not judged by price: the
pair check below plays both options in the same fights and keeps a pair only when the gap is at
most ${PAIR_MAX_EDGE * 100} points. Denial is built in, because the card you pass goes to the
rival; the auto-pick counts that, and so does the rival's own pick.

## Method

- (1) Pairs. For each pair, ${PAIR_N} fights per option. Each fight takes a day's draft, puts the
  pair in a round of its kind (or in place of a card round when the day has none), splits the
  other rounds at random or by the engine's auto-pick, and picks the player's skill
  (temperature ${TEMPS.join(', ')}), the rival's skill (the same) and the rival's lookahead
  (${LOOKS.join(' or ')}) at random. Each fight is played twice with the same dice, once with the
  chooser keeping each card. The number is the chooser's win-rate gain from the first card over
  the second, in points. The table was built by measuring all 550 like-for-like pairs (1,500
  fights per option, then 6,000 for every ability pair and the shield and heal pairs within 4
  points, in this day mix),
  dropping pairs a player would see through at a glance (two identical cards, or one card at least
  as good in every number, such as Oak Shield over Straw Hat), then choosing pairs so no card is
  in two and the gaps stay smallest.
- (2) Seat. Over ${DAYS} days both seats draft by the same rule, then the two hands fight both
  ways round, ${SEAT_FIGHTS} fights each. The number is how often the first chooser's hand wins.
- (3) Days. ${DAYS} day seeds from ${DAY_ONE}. Each day ${FAIR_SAMPLE} typical players draft with
  the engine's auto-pick (the dearer card for them, minus what it leaves the rival) and fight with
  the engine policy at temperature ${PLAYER_TEMP} (no lookahead), each with their own move noise.
  The rival picks with the same auto-pick from its own seat. The dice and the rival's moves are
  the day's own (seeded), exactly as in the live game. A day that leaves a typical player outside
  ${f2(FAIR_BAND.min)} to ${f2(FAIR_BAND.max)} rerolls its seed to \`ukiyo-daily:<date>:r<k>\` (the
  committed table; the sim fails if it drifts). Random pickers take either card at random.
- (4), (5): fight length and scores over the typical players' runs.

## Results

\`\`\`
${lines.join('\n')}
\`\`\`

### The pairs

The gap is the chooser's win-rate change, in points, from taking the first card over the second.

| Kind | Pair | Gap | The trade-off |
| --- | --- | --- | --- |
${pairRows}

### Typical player's win rate per day (days per bucket)

| Win rate | Days |
| --- | --- |
${histogram(typRates)}

### Random picker's win rate per day

| Win rate | Days |
| --- | --- |
${histogram(rndRates)}
`;
}

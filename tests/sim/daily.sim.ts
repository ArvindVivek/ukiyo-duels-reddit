// The daily balance sim (`npm run sim`). Over 365 day seeds it plays typical players (the engine's
// auto-pick draft, then the engine policy at a human-like temperature, see tuning.ts) against:
//   (a) the day's house rival, and
//   (b) the community rival: yesterday's winning hands from 50 drafted runs, best score first,
//       crowned by the same rule the live rollover uses (src/server/core/game.ts getRival), chained
//       day to day over the whole year.
// It reports per-day win rates, fight length and scores, derives the day rerolls and checks them
// against the committed table. SIM_WRITE=1 rewrites docs/BALANCE.md. SIM_TEMP / SIM_LOOK /
// SIM_PLAYER_TEMP / SIM_DAYS override the knobs for exploring; assertions run only on the defaults.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyDraftPick, autoChoice, createDraft, isDraftDone } from '../../src/shared/engine/draft';
import { seededRng } from '../../src/shared/engine/rng';
import type { CardId } from '../../src/shared/engine/types';
import { MAX_TURNS } from '../../src/shared/engine/turns';
import { addDays, baseSeed, DAY_ONE } from '../../src/shared/daily/day';
import { isFair, typicalRun, typicalRuns, winRate, type TypicalRun } from '../../src/shared/daily/fair';
import { DAY_REROLLS } from '../../src/shared/daily/rerolls';
import { fallbackRival } from '../../src/shared/daily/rival';
import type { RivalPolicy } from '../../src/shared/daily/run';
import { scoreRun } from '../../src/shared/daily/score';
import {
  COMMUNITY_CANDIDATES,
  FAIR_BAND,
  FAIR_SAMPLE,
  MAX_REROLLS,
  RIVAL_LOOKAHEAD,
  RIVAL_TEMPERATURE,
  TYPICAL_PLAYER_TEMPERATURE,
} from '../../src/shared/daily/tuning';

const env = (k: string, d: number) => (process.env[k] ? Number(process.env[k]) : d);
const POLICY: RivalPolicy = { temperature: env('SIM_TEMP', RIVAL_TEMPERATURE), lookahead: env('SIM_LOOK', RIVAL_LOOKAHEAD) };
const PLAYER_TEMP = env('SIM_PLAYER_TEMP', TYPICAL_PLAYER_TEMPERATURE);
const DAYS = env('SIM_DAYS', 365);
const EXPLORING = ['SIM_TEMP', 'SIM_LOOK', 'SIM_PLAYER_TEMP', 'SIM_DAYS'].some((k) => process.env[k]);
/** Drafted runs per day that compete to become tomorrow's community rival. */
const CONTENDERS = 50;

const seedOf = (date: string, k: number) => (k > 0 ? `${baseSeed(date)}:r${k}` : baseSeed(date));
const runs = (seed: string, rival: CardId[]) => typicalRuns(seed, rival, POLICY, PLAYER_TEMP);

/** A contender drafts like a person: mostly the auto-pick, sometimes a card they just like better. */
function contenderPicks(seed: string, i: number): number[] {
  const rng = seededRng(seed, 'contender', i);
  let d = createDraft('pick3', seed);
  const picks: number[] = [];
  while (!isDraftDone(d)) {
    const c = rng() < 0.6 ? autoChoice(d, 'a') : Math.floor(rng() * 3);
    picks.push(c);
    d = applyDraftPick(applyDraftPick(d, 'a', c).draft, 'b', 0).draft;
  }
  return picks;
}

/** The day's winning hands, best score first (ties: the earlier finisher), like the live board. */
function winners(seed: string, rival: CardId[]): CardId[][] {
  const wins: { score: number; i: number; hand: CardId[] }[] = [];
  for (let i = 0; i < CONTENDERS; i++) {
    const r = typicalRun(seed, contenderPicks(seed, i), rival, `c${i}`, POLICY, PLAYER_TEMP);
    if (r.won) wins.push({ score: scoreRun(r).total, i, hand: r.hand });
  }
  return wins.sort((a, b) => b.score - a.score || a.i - b.i).map((w) => w.hand);
}

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const f2 = (x: number) => `${Math.round(x * 100)}%`;

function histogram(rates: number[]): string {
  const bins = Array.from({ length: 10 }, () => 0);
  for (const r of rates) bins[Math.min(9, Math.floor(r * 10))]++;
  return bins.map((n, i) => `| ${i * 10}-${i === 9 ? 100 : i * 10 + 9}% | ${n} |`).join('\n');
}

describe('daily balance', () => {
  it('keeps a typical player near an even fight every day', () => {
    const rerolls: Record<string, number> = {};
    const house: TypicalRun[][] = [];
    const community: TypicalRun[][] = [];
    let unfairFirstChoice = 0;
    let housed = 0;
    let candidates: CardId[][] = [];

    for (let d = 0; d < DAYS; d++) {
      const date = addDays(DAY_ONE, d);
      // (a) the house rival, rerolled until the day is fair.
      let k = 0;
      let seed = seedOf(date, 0);
      let h = runs(seed, fallbackRival(seed).hand);
      while (!isFair(winRate(h)) && k < MAX_REROLLS) {
        k++;
        seed = seedOf(date, k);
        h = runs(seed, fallbackRival(seed).hand);
      }
      if (k > 0) rerolls[date] = k;
      house.push(h);

      // (b) today's community rival: the first of yesterday's top winning hands that is fair today.
      let rival = fallbackRival(seed).hand;
      if (d > 0) {
        let crowned: TypicalRun[] | null = null;
        for (const [i, hand] of candidates.slice(0, COMMUNITY_CANDIDATES).entries()) {
          const c = runs(seed, hand);
          if (isFair(winRate(c))) {
            crowned = c;
            rival = hand;
            break;
          }
          if (i === 0) unfairFirstChoice++;
        }
        if (crowned) community.push(crowned);
        else housed++;
      }
      candidates = winners(seed, rival);
    }

    const houseRates = house.map(winRate);
    const commRates = community.map(winRate);
    const all = [...house, ...community].flat();
    const turns = all.map((r) => r.turns);
    const winScores = all.filter((r) => r.won).map((r) => scoreRun(r).total);
    const lossScores = all.filter((r) => !r.won).map((r) => scoreRun(r).total);

    const lines = [
      `knobs: rival temperature ${POLICY.temperature}, lookahead ${POLICY.lookahead}; typical player temperature ${PLAYER_TEMP}; ${FAIR_SAMPLE} players per day and rival`,
      `(a) house rival, ${house.length} days: mean ${f2(mean(houseRates))}, min ${f2(Math.min(...houseRates))}, max ${f2(Math.max(...houseRates))}; days rerolled ${Object.keys(rerolls).length}`,
      `(b) community rival, ${community.length} days: mean ${f2(mean(commRates))}, min ${f2(Math.min(...commRates))}, max ${f2(Math.max(...commRates))}; best hand passed over as unfair ${unfairFirstChoice}, fell back to the house hand ${housed}`,
      `(c) turns per duel: median ${pct(turns, 0.5)}, p90 ${pct(turns, 0.9)} (cap ${MAX_TURNS})`,
      `(d) scores: wins p10 ${pct(winScores, 0.1)}, median ${pct(winScores, 0.5)}, p90 ${pct(winScores, 0.9)}, max ${Math.max(...winScores)}; losses median ${pct(lossScores, 0.5)}, max ${Math.max(...lossScores)}`,
    ];
    console.log(`${lines.join('\n')}\nrerolls: ${JSON.stringify(rerolls)}`);

    if (process.env.SIM_WRITE) {
      const doc = `# Balance (daily layer)

Written by \`SIM_WRITE=1 npm run sim\` (tests/sim/daily.sim.ts). The vendored engine's numbers are
never changed; only the knobs in \`src/shared/daily/tuning.ts\` and the reroll table in
\`src/shared/daily/rerolls.ts\` are tuned here.

## Method

- ${DAYS} day seeds from ${DAY_ONE}. For every day and rival, ${FAIR_SAMPLE} typical players draft
  with the engine's auto-pick and fight with the engine policy at temperature ${PLAYER_TEMP} (no
  lookahead), each with their own move noise. The dice and the rival's moves are the day's own
  (seeded), exactly as in the live game.
- (a) House rival: the auto-drafted seat-b hand. A day whose house rival leaves a typical player
  outside ${f2(FAIR_BAND.min)} to ${f2(FAIR_BAND.max)} rerolls its seed to
  \`ukiyo-daily:<date>:r<k>\` (the committed table; the sim fails if it drifts).
- (b) Community rival: each day ${CONTENDERS} drafted runs (60% auto-pick, 40% a random card of the
  three) fight that day's rival. The next day tries their winning hands best-first (up to
  ${COMMUNITY_CANDIDATES}) and crowns the first one that is fair on the new day, else the house
  hand. This is the live rollover rule, chained over the whole year.
- (c), (d): fight length and scores over every simulated run.

## Results

\`\`\`
${lines.join('\n')}
\`\`\`

The community rival is fair by construction (the rollover checks it with the same measure), so its
min and max sit inside the band; its mean is the number to watch.

### Typical player's win rate per day vs the house rival (days per bucket)

| Win rate | Days |
| --- | --- |
${histogram(houseRates)}

### Typical player's win rate per day vs the community rival

| Win rate | Days |
| --- | --- |
${histogram(commRates)}
`;
      writeFileSync(fileURLToPath(new URL('../../docs/BALANCE.md', import.meta.url)), doc);
      const table = Object.entries(rerolls).map(([d, k]) => `  '${d}': ${k},`).join('\n');
      writeFileSync(
        fileURLToPath(new URL('../../src/shared/daily/rerolls.ts', import.meta.url)),
        `// Generated by \`SIM_WRITE=1 npm run sim\` (tests/sim/daily.sim.ts); do not edit by hand.
// A day listed here plays seed \`ukiyo-daily:<date>:r<k>\`, because the house rival of every
// earlier seed left a typical player outside FAIR_BAND. Days past the table play their base seed.
export const DAY_REROLLS: Readonly<Record<string, number>> = {
${table}
};
`,
      );
    }

    if (EXPLORING) return;
    expect(rerolls).toEqual(DAY_REROLLS);
    for (const rates of [houseRates, commRates]) {
      expect(Math.min(...rates)).toBeGreaterThanOrEqual(FAIR_BAND.min);
      expect(Math.max(...rates)).toBeLessThanOrEqual(FAIR_BAND.max);
      expect(mean(rates)).toBeGreaterThanOrEqual(0.45);
      expect(mean(rates)).toBeLessThanOrEqual(0.65);
    }
  });
});

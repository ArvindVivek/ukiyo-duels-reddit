// The duel playback (src/client/playback.ts) turns the engine's turn beats into on-screen steps.
// Whatever the beats, the health it ends on must be the engine's, and no line may read broken.
import { describe, expect, it } from 'vitest';
import { playbackSteps } from '../../src/client/playback';
import { fallbackRival } from '../../src/shared/daily/rival';
import { pickCard, playTurn, RIVAL, startRun, YOU, type Run } from '../../src/shared/daily/run';
import { daySeed } from '../../src/shared/daily/day';
import { legalActions } from '../../src/shared/engine/turns';

function playDay(date: string, pickIndex: number, check: (run: Run, steps: ReturnType<typeof playbackSteps>) => void) {
  const seed = daySeed(date);
  const run = startRun(seed, fallbackRival(seed).hand);
  for (let i = 0; i < 6; i++) pickCard(run, (pickIndex + i) % 3);
  while (!run.result) {
    const before = { [YOU]: run.you!.hp, [RIVAL]: run.rival!.hp };
    // Cycle through whatever is legal so cards, abilities and plain moves all get played.
    const options = legalActions(run.you!);
    const r = playTurn(run, options[run.turn % options.length]);
    if ('error' in r) throw new Error(r.error);
    check(run, playbackSteps(r.outcome, before, { you: 'you', rival: 'Ronin' }, { you: run.you!, rival: run.rival! }));
  }
}

describe('playbackSteps', () => {
  it('ends every turn on the engine health and never shows a broken line', () => {
    let turns = 0;
    for (const date of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']) {
      for (const pick of [0, 1, 2]) {
        playDay(date, pick, (run, steps) => {
          turns++;
          expect(steps.length).toBeGreaterThan(0);
          expect(steps.at(-1)!.hp).toEqual({ [YOU]: run.you!.hp, [RIVAL]: run.rival!.hp });
          for (const s of steps) {
            expect(s.ms).toBeGreaterThanOrEqual(0);
            const text = [s.caption ?? '', s.title ?? '', ...s.floats.map((f) => f.text)].join(' | ');
            expect(text).not.toMatch(/undefined|NaN|null|\[object/);
            if (s.caption !== null) expect(s.caption.trim()).not.toBe('');
          }
        });
      }
    }
    expect(turns).toBeGreaterThan(50);
  });
});

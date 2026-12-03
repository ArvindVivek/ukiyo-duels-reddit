// A duel turn plays at the stage director's own pace (stage/duelShow.ts): card reveal, dice, wind-up,
// the hit and its number, the waits, then a settle, slow enough to follow. An earlier 3.4 s budget
// squeezed a typical turn up to 4x ("too fast to tell what's going on"); this pins that it never
// comes back, and that no caption says a card "rests" (the game says "waits" everywhere).
import { describe, expect, it } from 'vitest';
import { daySeed } from '../../src/shared/daily/day';
import { pickCard, playTurn, RIVAL, rivalHand, startRun, YOU, YOUR_PICKS } from '../../src/shared/daily/run';
import { legalActions } from '../../src/shared/engine/turns';
import { turnLengthMs, turnPlayback } from '../../src/client/stage/duelShow';
import { STAGE_REVEAL_MS } from '../../src/client/stage/hudPlay';
import { TUTORIAL_TURN } from '../../src/client/tutorial/script';

/** Real time a playback takes at 60 frames a second, from its first tick to done. */
function realMs(pb: ReturnType<typeof turnPlayback>): number {
  let t = 0;
  pb.tick(0);
  while (!pb.done() && t < 60_000) {
    t += 1000 / 60;
    pb.tick(t);
  }
  return t;
}

/** Playback time the played cards appear, and the first die or blow number after them. */
type Turn = { planned: number; real: number; captions: string[]; revealAt: number | null; clashAt: number | null };

function playDays(): Turn[] {
  const out: Turn[] = [];
  for (const date of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) {
    for (const pick of [0, 1]) {
      const run = startRun(daySeed(date));
      for (let i = 0; i < YOUR_PICKS; i++) pickCard(run, (pick + i) % 2);
      while (!run.result) {
        const before = { [YOU]: run.you!.hp, [RIVAL]: run.rival!.hp };
        const theirs = rivalHand(run);
        const options = legalActions(run.you!);
        const r = playTurn(run, options[run.turn % options.length]);
        if ('error' in r) throw new Error(r.error);
        const pb = turnPlayback(run, theirs, r.outcome, before, false, 0);
        const captions: string[] = [];
        pb.subscribe((cue) => {
          if (cue.kind === 'caption') captions.push(cue.text);
        });
        const revealAt = pb.plan.cues.find((c) => c.kind === 'reveal')?.at ?? null;
        const clashAt = pb.plan.cues.find((c) => c.kind === 'dice' || c.kind === 'number')?.at ?? null;
        out.push({ planned: pb.plan.totalMs, real: realMs(pb), captions, revealAt, clashAt });
      }
    }
  }
  return out;
}

describe('duel turn pacing', () => {
  const turns = playDays();

  it('plays every turn at its planned length, never squeezed', () => {
    expect(turns.length).toBeGreaterThan(20);
    for (const t of turns) {
      // A hit-stop freezes the clock and the catch-up wins it back, so the turn ends on its plan
      // (one frame either way), not on some shorter budget.
      expect(t.real).toBeGreaterThanOrEqual(t.planned - 20);
      expect(t.real).toBeLessThanOrEqual(t.planned + 40);
    }
  });

  it('gives a typical turn several seconds to follow', () => {
    const sorted = turns.map((t) => t.real).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    // Reveal (2 s on the stage), dice, wind-up, the hit and its number, the health bar and the
    // settle each get their own beat: over these days a turn runs about 7 to 21 s, typically about
    // 10.5, never a 3 s blur. The crowdedest (two abilities and a knockout) stay near 21 s.
    expect(median).toBeGreaterThanOrEqual(9500);
    expect(sorted[0]).toBeGreaterThanOrEqual(6500);
    expect(sorted.at(-1)).toBeLessThanOrEqual(23_000);
    console.info(`turn length: min ${Math.round(sorted[0]!)} ms, median ${Math.round(median)} ms, max ${Math.round(sorted.at(-1)!)} ms over ${sorted.length} turns`);
  });

  it('holds the played cards for the whole stage reveal before any die or blow', () => {
    const revealed = turns.filter((t) => t.revealAt !== null && t.clashAt !== null);
    expect(revealed.length).toBeGreaterThan(20);
    for (const t of revealed) expect(t.clashAt! - t.revealAt!).toBeGreaterThanOrEqual(STAGE_REVEAL_MS);
  });

  it('says "wait", never "rest", in what the turn says', () => {
    for (const t of turns) for (const c of t.captions) expect(c).not.toMatch(/\brest(s|ing|ed)?\b/i);
  });

  it('plans the tutorial turn at the same pace', () => {
    const { hands, maxHp, outcome } = TUTORIAL_TURN;
    const ms = turnLengthMs(outcome, { hands, maxHp, before: { [YOU]: maxHp.you, [RIVAL]: maxHp.rival }, reducedMotion: false });
    expect(ms).toBeGreaterThanOrEqual(4000);
  });
});

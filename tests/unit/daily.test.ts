import { describe, expect, it } from 'vitest';
import { createDraft } from '../../src/shared/engine/draft';
import { tournamentKit } from '../../src/shared/engine/kit';
import { chooseAction } from '../../src/shared/engine/policy';
import { seededRng, turnRng } from '../../src/shared/engine/rng';
import { MAX_TURNS, newFighter, resolveTurn } from '../../src/shared/engine/turns';
import { addDays, dayNumber, daySeed, daysBetween, isDate, shortDate, utcDate } from '../../src/shared/daily/day';
import { autoDraftHands, communityRival, fallbackRival, parseRival, rivalFighter } from '../../src/shared/daily/rival';
import {
  currentOffer,
  isAction,
  isRunLog,
  phaseOf,
  pickCard,
  pickedHand,
  playTurn,
  replayRun,
  startRun,
  type Run,
} from '../../src/shared/daily/run';
import { formatScore, scoreRun } from '../../src/shared/daily/score';
import { advanceStreak, liveStreak, streakFlair } from '../../src/shared/daily/streak';
import { legalActions } from '../../src/shared/engine/turns';

describe('engine smoke', () => {
  it('drafts and fights a seeded duel to a decision within the turn cap', () => {
    const hands = autoDraftHands('smoke');
    const a = newFighter('a', 'A', tournamentKit(hands.a));
    const b = newFighter('b', 'B', tournamentKit(hands.b));
    // Tournament health is 20 + 5; an Ox charm in the hand adds its own 5 on top.
    expect(a.hp).toBeGreaterThanOrEqual(25);
    let over = false;
    for (let t = 1; t <= MAX_TURNS && !over; t++) {
      const actA = chooseAction(a, b, seededRng('smoke', 'a', t), 2);
      const actB = chooseAction(b, a, seededRng('smoke', 'b', t), 2);
      over = resolveTurn(a, b, actA, actB, turnRng('smoke', t), t).over;
    }
    expect(over).toBe(true);
  });
});

describe('the daily calendar', () => {
  it('numbers days from Dec 1 2026 in UTC', () => {
    expect(dayNumber('2026-12-01')).toBe(1);
    expect(dayNumber('2026-12-03')).toBe(3);
    expect(dayNumber('2027-01-01')).toBe(32);
    expect(utcDate(new Date('2026-12-02T23:59:59Z'))).toBe('2026-12-02');
    expect(utcDate(new Date('2026-12-02T23:59:59-08:00'))).toBe('2026-12-03');
  });
  it('steps across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
  });
  it('seeds every day from its date', () => {
    expect(daySeed('2026-12-05')).toMatch(/^ukiyo-daily:2026-12-05(:r\d+)?$/);
    expect(shortDate('2026-12-03')).toBe('Dec 3');
  });
  it('validates dates', () => {
    expect(isDate('2026-12-01')).toBe(true);
    expect(isDate('2026-13-01')).toBe(false);
    expect(isDate('12/01/2026')).toBe(false);
    expect(isDate(5)).toBe(false);
  });
});

describe('the rival', () => {
  it('is the same for everyone on a day', () => {
    expect(fallbackRival('ukiyo-daily:2026-12-01')).toEqual(fallbackRival('ukiyo-daily:2026-12-01'));
    expect(fallbackRival('x').hand).toHaveLength(6);
    expect(fallbackRival('x').author).toBeNull();
  });
  it('drafts the house hand from the seat-b offers', () => {
    const seed = 'ukiyo-daily:2026-12-07';
    const draft = createDraft('pick3', seed);
    fallbackRival(seed).hand.forEach((id, round) => expect(draft.offers.b[round]).toContain(id));
  });
  it('credits a community hand and wears the day\'s fighter', () => {
    const hand = autoDraftHands('y').a;
    const r = communityRival('ukiyo-daily:2026-12-02', hand, 'someone', '2026-12-01');
    expect(r).toEqual({ fighter: rivalFighter('ukiyo-daily:2026-12-02'), hand, author: 'someone', fromDate: '2026-12-01' });
    expect(parseRival(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });
  it('rejects a broken stored rival', () => {
    expect(parseRival(null)).toBeNull();
    expect(parseRival({ fighter: 'ronin', hand: ['nope', 'a', 'b', 'c', 'd', 'e'] })).toBeNull();
    expect(parseRival({ fighter: 'snoo', hand: autoDraftHands('z').a })).toBeNull();
  });
});

function playOut(run: Run): void {
  while (phaseOf(run) === 'fight') {
    const r = playTurn(run, legalActions(run.you!)[0]);
    if ('error' in r) throw new Error(r.error);
  }
}

describe('a run', () => {
  const seed = 'ukiyo-daily:2026-12-01';
  const rival = fallbackRival(seed).hand;

  it('offers the seat-a cards, round by round', () => {
    const run = startRun(seed, rival);
    const offers = createDraft('pick3', seed).offers.a;
    for (let round = 0; round < 6; round++) {
      expect(currentOffer(run)).toEqual(offers[round]);
      expect(pickCard(run, round % 3)).toBeNull();
    }
    expect(pickedHand(run)).toEqual(offers.map((o, i) => o[i % 3]));
    expect(phaseOf(run)).toBe('fight');
    expect(run.you!.hp).toBeGreaterThanOrEqual(25);
  });

  it('rejects a pick outside the offer and an illegal move', () => {
    const run = startRun(seed, rival);
    expect(pickCard(run, 3)).toBeTruthy();
    expect(pickCard(run, -1)).toBeTruthy();
    expect(playTurn(run, { kind: 'strike' })).toEqual({ error: 'the draft is not done' });
    for (let i = 0; i < 6; i++) pickCard(run, 0);
    expect(playTurn(run, { kind: 'card', slot: 9 })).toHaveProperty('error');
  });

  it('replays to the identical state from its log', () => {
    const run = startRun(seed, rival);
    for (let i = 0; i < 6; i++) pickCard(run, 2);
    playOut(run);
    expect(run.result).not.toBeNull();
    const again = replayRun(seed, rival, JSON.parse(JSON.stringify(run.log)));
    expect(again.error).toBeUndefined();
    expect(again.run.result).toEqual(run.result);
    expect(again.run.outcomes).toEqual(run.outcomes);
  });

  it('uses different dice for a practice fight seed', () => {
    const a = replayRun(seed, rival, { picks: [0, 0, 0, 0, 0, 0], actions: [] }).run;
    const b = replayRun(seed, rival, { picks: [0, 0, 0, 0, 0, 0], actions: [] }, 'practice-1').run;
    playOut(a);
    playOut(b);
    expect(a.outcomes).not.toEqual(b.outcomes);
  });

  it('validates network shapes', () => {
    expect(isAction({ kind: 'strike' })).toBe(true);
    expect(isAction({ kind: 'card', slot: 4 })).toBe(true);
    expect(isAction({ kind: 'card' })).toBe(false);
    expect(isAction({ kind: 'nuke' })).toBe(false);
    expect(isRunLog({ picks: [0, 1], actions: [{ kind: 'guard' }] })).toBe(true);
    expect(isRunLog({ picks: [0.5], actions: [] })).toBe(false);
    expect(isRunLog({ picks: [], actions: Array(21).fill({ kind: 'strike' }) })).toBe(false);
  });
});

describe('scoring', () => {
  it('adds a win, health left and turns to spare', () => {
    const s = scoreRun({ won: true, turns: 7, hpLeft: 14, dealt: 30 });
    expect(s.total).toBe(1000 + 14 * 40 + 13 * 25);
    expect(s.parts.map((p) => p.label)).toEqual(['Win', '14 health left × 40', '13 turns to spare × 25']);
  });
  it('scores a loss by damage dealt, always below any win', () => {
    expect(scoreRun({ won: false, turns: 20, hpLeft: 0, dealt: 22 }).total).toBe(220);
    const worstWin = scoreRun({ won: true, turns: MAX_TURNS, hpLeft: 1, dealt: 0 }).total;
    const bestLoss = scoreRun({ won: false, turns: MAX_TURNS, hpLeft: 0, dealt: 99 }).total;
    expect(worstWin).toBeGreaterThan(bestLoss);
  });
  it('formats with US separators', () => {
    expect(formatScore(1795)).toBe('1,795');
  });
});

describe('streaks', () => {
  it('counts consecutive days and resets after a gap', () => {
    let r = advanceStreak(null, '2026-12-01');
    r = advanceStreak(r, '2026-12-02');
    r = advanceStreak(r, '2026-12-03');
    expect(r).toEqual({ last: '2026-12-03', streak: 3, best: 3 });
    expect(advanceStreak(r, '2026-12-03')).toBe(r);
    r = advanceStreak(r, '2026-12-05');
    expect(r).toEqual({ last: '2026-12-05', streak: 1, best: 3 });
  });
  it('never moves back for an older day', () => {
    const r = { last: '2026-12-05', streak: 4, best: 4 };
    expect(advanceStreak(r, '2026-12-02')).toBe(r);
  });
  it('shows a streak only while it is alive', () => {
    const r = { last: '2026-12-05', streak: 4, best: 4 };
    expect(liveStreak(r, '2026-12-05')).toBe(4);
    expect(liveStreak(r, '2026-12-06')).toBe(4);
    expect(liveStreak(r, '2026-12-07')).toBe(0);
    expect(liveStreak(null, '2026-12-07')).toBe(0);
    expect(streakFlair(7)).toBe('7-day streak');
    expect(streakFlair(1)).toBe('1-day streak');
  });
});

import { describe, expect, it } from 'vitest';
import { applyDraftPick, DRAFT_TABLES, draftHands, giveTakeChooser } from '../../src/shared/engine/draft';
import { tournamentKit } from '../../src/shared/engine/kit';
import { chooseAction } from '../../src/shared/engine/policy';
import { seededRng, turnRng } from '../../src/shared/engine/rng';
import { MAX_TURNS, newFighter, resolveTurn } from '../../src/shared/engine/turns';
import { addDays, dayNumber, daySeed, daysBetween, isDate, shortDate, utcDate } from '../../src/shared/daily/day';
import { dailyDraft, kindOfCard, PAIR_TABLE, rivalChoice } from '../../src/shared/daily/pairs';
import { dayRival, FIGHTERS, rivalFighter } from '../../src/shared/daily/rival';
import {
  currentPair,
  draftRows,
  isAction,
  isRunLog,
  phaseOf,
  pickCard,
  pickedHand,
  playTurn,
  replayRun,
  rivalHand,
  startRun,
  YOUR_PICKS,
  type Run,
} from '../../src/shared/daily/run';
import { formatScore, scoreRun } from '../../src/shared/daily/score';
import { advanceStreak, liveStreak, streakFlair } from '../../src/shared/daily/streak';
import { legalActions } from '../../src/shared/engine/turns';

describe('engine smoke', () => {
  it('drafts and fights a seeded duel to a decision within the turn cap', () => {
    const run = startRun('smoke');
    while (phaseOf(run) === 'draft') pickCard(run, 0);
    const a = newFighter('a', 'A', tournamentKit(pickedHand(run)));
    const b = newFighter('b', 'B', tournamentKit(rivalHand(run)));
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
  it('is a look and a name, the same for everyone on a day', () => {
    const seed = 'ukiyo-daily:2026-12-01';
    expect(dayRival(seed)).toEqual({ fighter: rivalFighter(seed) });
    expect(FIGHTERS.map((f) => f.id)).toContain(dayRival(seed).fighter);
  });
});

describe('the pair table', () => {
  it('pairs like with like, from draftable cards, and never lists a card twice', () => {
    const seen = new Set<string>();
    for (const p of PAIR_TABLE) {
      expect(p.ids.map(kindOfCard)).toEqual([p.kind, p.kind]);
      for (const id of p.ids) {
        expect([...DRAFT_TABLES.cards, ...DRAFT_TABLES.abilities]).toContain(id);
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
      expect(p.why.length).toBeGreaterThan(10);
    }
    // Enough pairs that any day can fill two of a kind, and the two ability rounds.
    for (const kind of ['weapon', 'shield', 'mend', 'ability'] as const) {
      expect(PAIR_TABLE.filter((p) => p.kind === kind).length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('the daily draft', () => {
  const seeds = Array.from({ length: 200 }, (_, i) => `ukiyo-daily:test-${i}`);

  it('is the same for a seed and differs across seeds', () => {
    expect(dailyDraft('ukiyo-daily:2026-12-01')).toEqual(dailyDraft('ukiyo-daily:2026-12-01'));
    expect(dailyDraft('ukiyo-daily:2026-12-01')).not.toEqual(dailyDraft('ukiyo-daily:2026-12-02'));
  });

  it('shows four like-for-like card pairs (two or more weapon pairs) then two ability pairs, no card twice', () => {
    for (const seed of seeds) {
      const d = dailyDraft(seed);
      expect(d.kind).toBe('give-take');
      expect(d.offers.a).toEqual(d.offers.b);
      expect(d.offers.a).toHaveLength(6);
      const kinds = d.offers.a.map((pair) => {
        expect(pair).toHaveLength(2);
        expect(kindOfCard(pair[0])).toBe(kindOfCard(pair[1]));
        return kindOfCard(pair[0]);
      });
      expect(kinds.slice(4)).toEqual(['ability', 'ability']);
      const cards = kinds.slice(0, 4);
      expect(cards).not.toContain('ability');
      // At least two weapon rounds, never two shield or two heal rounds (those days stall).
      expect(cards.filter((k) => k === 'weapon').length).toBeGreaterThanOrEqual(2);
      expect(cards.filter((k) => k === 'shield').length).toBeLessThanOrEqual(1);
      expect(cards.filter((k) => k === 'mend').length).toBeLessThanOrEqual(1);
      const ids = d.offers.a.flat();
      expect(new Set(ids).size).toBe(12);
    }
  });

  it('lets you choose in rounds 1, 3 and 5 and the rival in 2, 4 and 6', () => {
    expect([1, 2, 3, 4, 5, 6].map(giveTakeChooser)).toEqual(['a', 'b', 'a', 'b', 'a', 'b']);
  });

  it('has a rival pick that is a legal index and depends only on the draft', () => {
    for (const seed of seeds.slice(0, 20)) {
      const { draft } = applyDraftPick(dailyDraft(seed), 'a', 1);
      const c = rivalChoice(draft);
      expect([0, 1]).toContain(c);
      expect(rivalChoice(JSON.parse(JSON.stringify(draft)))).toBe(c);
      // A run makes exactly that pick for the rival in round 2.
      const run = startRun(seed);
      pickCard(run, 1);
      expect(run.draft.picks.b[1]).toBe(c);
    }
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

  it('shows every pair up front, applies your pick then the rival\'s, and splits each pair', () => {
    const run = startRun(seed);
    const pairs = dailyDraft(seed).offers.a;
    expect(draftRows(run).map((r) => r.pair)).toEqual(pairs);
    expect(draftRows(run).map((r) => r.chooser)).toEqual(['you', 'rival', 'you', 'rival', 'you', 'rival']);
    expect(draftRows(run).every((r) => r.taken === null)).toBe(true);
    for (let i = 0; i < YOUR_PICKS; i++) {
      const round = 2 * i + 1;
      expect(currentPair(run)).toEqual(pairs[round - 1]);
      expect(pickCard(run, i % 2)).toBeNull();
      const rows = draftRows(run);
      expect(rows[round - 1].taken).toBe(i % 2);
      // The rival's round after yours is already played, by its own rule.
      expect(rows[round].taken).toBe(run.draft.picks.b[round]);
      expect([0, 1]).toContain(rows[round].taken);
    }
    expect(currentPair(run)).toEqual([]);
    expect(run.log.picks).toEqual([0, 1, 0]);
    const hands = draftHands(run.draft);
    expect(pickedHand(run)).toEqual(hands.a.map((c) => c?.id));
    expect(rivalHand(run)).toEqual(hands.b.map((c) => c?.id));
    // Each pair is split: one card to each side.
    pairs.forEach((pair, r) => expect([pickedHand(run)[r], rivalHand(run)[r]].sort()).toEqual([...pair].sort()));
    expect(phaseOf(run)).toBe('fight');
    expect(run.you!.hp).toBeGreaterThanOrEqual(25);
  });

  it('rejects a pick outside the pair, a pick after the draft, and an illegal move', () => {
    const run = startRun(seed);
    expect(pickCard(run, 2)).toBeTruthy();
    expect(pickCard(run, -1)).toBeTruthy();
    expect(pickCard(run, 0.5)).toBeTruthy();
    expect(run.log.picks).toEqual([]);
    expect(playTurn(run, { kind: 'strike' })).toEqual({ error: 'the draft is not done' });
    for (let i = 0; i < YOUR_PICKS; i++) expect(pickCard(run, 0)).toBeNull();
    expect(pickCard(run, 0)).toBeTruthy();
    expect(run.log.picks).toHaveLength(YOUR_PICKS);
    expect(playTurn(run, { kind: 'card', slot: 9 })).toHaveProperty('error');
  });

  it('replays to the identical state from a 3-pick log', () => {
    const run = startRun(seed);
    for (let i = 0; i < YOUR_PICKS; i++) pickCard(run, 1);
    playOut(run);
    expect(run.result).not.toBeNull();
    expect(run.log.picks).toEqual([1, 1, 1]);
    const again = replayRun(seed, JSON.parse(JSON.stringify(run.log)));
    expect(again.error).toBeUndefined();
    expect(rivalHand(again.run)).toEqual(rivalHand(run));
    expect(again.run.result).toEqual(run.result);
    expect(again.run.outcomes).toEqual(run.outcomes);
  });

  it('refuses a log with a bad pick', () => {
    expect(replayRun(seed, { picks: [0, 2], actions: [] }).error).toBeTruthy();
  });

  it('uses different dice for a practice fight seed', () => {
    const a = replayRun(seed, { picks: [0, 0, 0], actions: [] }).run;
    const b = replayRun(seed, { picks: [0, 0, 0], actions: [] }, 'practice-1').run;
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
    expect(isRunLog({ picks: [2], actions: [] })).toBe(false);
    expect(isRunLog({ picks: [0, 1, 0, 1], actions: [] })).toBe(false);
    expect(isRunLog({ picks: [], actions: Array(21).fill({ kind: 'strike' }) })).toBe(false);
  });
});

describe('scoring', () => {
  it('adds a win, health left and turns to spare', () => {
    const s = scoreRun({ won: true, turns: 7, hpLeft: 14, dealt: 30 });
    expect(s.total).toBe(1000 + 14 * 40 + 13 * 25);
    expect(s.parts.map((p) => p.label)).toEqual(['Win', '14 health left, 40 points each', '13 turns to spare, 25 points each']);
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

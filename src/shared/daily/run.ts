// One player's daily run: a six-round pair draft against Today's Rival, then the duel. Every step
// is a pure function of the day's seed and the player's own choices (the rival's draft picks are
// deterministic, see pairs.ts rivalChoice), so the server stores only those choices (a few bytes)
// and both sides rebuild the same state by replaying them.
import {
  applyDraftPick,
  DRAFT_ROUNDS,
  draftHands,
  giveTakeChooser,
  isDraftDone,
  offerFor,
  type DraftState,
} from '../engine/draft';
import { tournamentKit } from '../engine/kit';
import { chooseAction } from '../engine/policy';
import { seededRng, turnRng } from '../engine/rng';
import type { CardId, Hand } from '../engine/types';
import { HAND_CARD_SLOTS } from '../engine/types';
import { dailyDraft, rivalChoice } from './pairs';
import {
  isLegal,
  MAX_TURNS,
  newFighter,
  resolveTurn,
  type BattleAction,
  type FighterState,
  type TurnOutcome,
} from '../engine/turns';
import { RIVAL_LOOKAHEAD, RIVAL_TEMPERATURE } from './tuning';

export const YOU = 'you';
export const RIVAL = 'rival';

/** `picks`: your own draft choices only (rounds 1, 3 and 5), each 0 or 1. */
export type RunLog = { picks: number[]; actions: BattleAction[] };

/** How many draft rounds you choose in (the rival chooses the other half). */
export const YOUR_PICKS = DRAFT_ROUNDS / 2;

/** One draft round, open from the start. `taken` is the index the chooser kept (null until played). */
export type DraftRow = {
  round: number;
  chooser: 'you' | 'rival';
  kind: 'card' | 'ability';
  pair: [CardId, CardId];
  taken: 0 | 1 | null;
};

export type RunResult = { won: boolean; turns: number; hpLeft: number; dealt: number };

export type RivalPolicy = { temperature: number; lookahead: number };
export const RIVAL_POLICY: RivalPolicy = { temperature: RIVAL_TEMPERATURE, lookahead: RIVAL_LOOKAHEAD };

export type Run = {
  seed: string;
  /** Always RIVAL_POLICY in the game; the balance sim tries others. */
  policy: RivalPolicy;
  /** Seeds the dice and the rival's choices; the daily run uses `<seed>:fight`, practice a random one. */
  fightSeed: string;
  draft: DraftState;
  you: FighterState | null;
  rival: FighterState | null;
  /** The number of the next turn to play (1-based). */
  turn: number;
  log: RunLog;
  outcomes: TurnOutcome[];
  result: RunResult | null;
};

export type Phase = 'draft' | 'fight' | 'over';

export function phaseOf(run: Run): Phase {
  if (!isDraftDone(run.draft)) return 'draft';
  return run.result ? 'over' : 'fight';
}

export function dailyFightSeed(seed: string): string {
  return `${seed}:fight`;
}

export function startRun(seed: string, fightSeed = dailyFightSeed(seed), policy: RivalPolicy = RIVAL_POLICY): Run {
  return {
    seed,
    policy,
    fightSeed,
    draft: dailyDraft(seed),
    you: null,
    rival: null,
    turn: 1,
    log: { picks: [], actions: [] },
    outcomes: [],
    result: null,
  };
}

/** The pair you choose from now (empty once the draft is done). You always choose next: the rival's picks apply at once. */
export function currentPair(run: Run): CardId[] {
  return offerFor(run.draft, 'a');
}

/** All six rounds, open from the start, with what each chooser kept so far. */
export function draftRows(run: Run): DraftRow[] {
  return Array.from({ length: DRAFT_ROUNDS }, (_, i) => {
    const round = i + 1;
    const seat = giveTakeChooser(round);
    const [x, y] = run.draft.offers.a[i];
    const p = run.draft.picks[seat][i];
    return {
      round,
      chooser: seat === 'a' ? 'you' : 'rival',
      kind: round > HAND_CARD_SLOTS ? 'ability' : 'card',
      pair: [x, y],
      taken: p === 0 || p === 1 ? p : null,
    };
  });
}

const ids = (hand: Hand): CardId[] => hand.flatMap((c) => (c ? [c.id] : []));

/** Your cards so far, in hand order (slots 0-3 cards, 4-5 abilities once full). */
export function pickedHand(run: Run): CardId[] {
  return ids(draftHands(run.draft).a);
}

/** The rival's cards so far, in hand order. */
export function rivalHand(run: Run): CardId[] {
  return ids(draftHands(run.draft).b);
}

/** Applies your pick, then the rival's next pick (if the draft has one left). */
export function pickCard(run: Run, choice: number): string | null {
  if (isDraftDone(run.draft)) return 'the draft is over';
  const mine = applyDraftPick(run.draft, 'a', choice);
  if (mine.error) return mine.error;
  run.draft = mine.draft;
  run.log.picks.push(choice);
  if (!isDraftDone(run.draft)) run.draft = applyDraftPick(run.draft, 'b', rivalChoice(run.draft)).draft;
  if (isDraftDone(run.draft)) {
    run.you = newFighter(YOU, 'You', tournamentKit(pickedHand(run)));
    run.rival = newFighter(RIVAL, 'Rival', tournamentKit(rivalHand(run)));
  }
  return null;
}

/** The rival's move for the coming turn: seeded, so the server and a replay always agree. */
export function rivalAction(run: Run): BattleAction {
  if (!run.you || !run.rival) throw new Error('rivalAction before the fight');
  const rng = seededRng(run.fightSeed, 'rival', run.turn);
  return chooseAction(run.rival, run.you, rng, run.policy.temperature, run.policy.lookahead);
}

export type ActResult = { outcome: TurnOutcome; rival: BattleAction } | { error: string };

export function playTurn(run: Run, action: BattleAction): ActResult {
  if (!run.you || !run.rival) return { error: 'the draft is not done' };
  if (run.result) return { error: 'the duel is over' };
  if (!isAction(action) || !isLegal(run.you, action)) return { error: 'that move is not ready' };
  const move: BattleAction = action.kind === 'card' ? { kind: 'card', slot: action.slot } : { kind: action.kind };
  const rival = rivalAction(run);
  const outcome = resolveTurn(run.you, run.rival, move, rival, turnRng(run.fightSeed, run.turn), run.turn);
  run.log.actions.push(move);
  run.outcomes.push(outcome);
  if (outcome.over) {
    run.result = {
      won: outcome.winnerId === YOU,
      turns: run.turn,
      hpLeft: Math.max(0, run.you.hp),
      dealt: run.you.dealt ?? 0,
    };
  }
  run.turn += 1;
  return { outcome, rival };
}

/** Rebuilds a run from its log; `error` names the first step that did not apply. */
export function replayRun(seed: string, log: RunLog, fightSeed = dailyFightSeed(seed)): { run: Run; error?: string } {
  const run = startRun(seed, fightSeed);
  for (const choice of log.picks) {
    const error = pickCard(run, choice);
    if (error) return { run, error };
  }
  for (const action of log.actions) {
    const r = playTurn(run, action);
    if ('error' in r) return { run, error: r.error };
  }
  return { run };
}

/** A well-formed action from the network (shape only; legality is the engine's call). */
export function isAction(a: unknown): a is BattleAction {
  if (!a || typeof a !== 'object') return false;
  const { kind, slot } = a as { kind?: unknown; slot?: unknown };
  if (kind === 'card') return typeof slot === 'number' && Number.isInteger(slot) && slot >= 0 && slot < 6;
  return kind === 'strike' || kind === 'guard' || kind === 'tend' || kind === 'gamble';
}

/** A well-formed log from the network or Redis. */
export function isRunLog(raw: unknown): raw is RunLog {
  if (!raw || typeof raw !== 'object') return false;
  const { picks, actions } = raw as { picks?: unknown; actions?: unknown };
  return (
    Array.isArray(picks) &&
    picks.length <= YOUR_PICKS &&
    picks.every((p) => p === 0 || p === 1) &&
    Array.isArray(actions) &&
    actions.length <= MAX_TURNS &&
    actions.every(isAction)
  );
}

// A match as a pure reducer (PLAN 1.3 item 5, 7.2): draft → versus → pick → playback → … → over.
// The server runs it and clients replay with it. The same state and input always give the same
// next state and effects, and the input state is never mutated (resolveTurn mutates fighters, so
// they are cloned first).
import {
  applyDraftPick,
  autoChoice,
  awaitingSeats,
  createDraft,
  draftHands,
  giveTakeChooser,
  isDraftDone,
  offerFor,
  type DraftState,
} from "./draft";
import { eventKit } from "./content/events";
import { fighterHealth } from "./content/fighter";
import { buildKit } from "./kit";
import { chooseAction } from "./policy";
import { seededRng, turnRng } from "./rng";
import { playbackMs as timelinePlaybackMs } from "./timeline";
import { isLegal, newFighter, resolveTurn, type BattleAction, type FighterState, type TurnOutcome } from "./turns";
import type {
  CardId,
  DraftKind,
  Hand,
  MatchConfig,
  MatchEffect,
  MatchInput,
  MatchPhase,
  MatchPlayer,
  MatchRules,
  ModeId,
  OverReason,
  PlaybackFn,
  Seat,
} from "./types";

export const SEATS: readonly Seat[] = ["a", "b"];

export function otherSeat(seat: Seat): Seat {
  return seat === "a" ? "b" : "a";
}

export interface MatchState {
  /** Increments on every accepted step (optimistic concurrency on the server). */
  v: number;
  config: MatchConfig;
  /** Server ms of the `start` input; null until then. */
  startedAt: number | null;
  phase: MatchPhase;
  /** The turn being picked or played back, from 1 (0 before the first pick). */
  turn: number;
  /** The hands as played, with forceLevel and gildAll applied; null until the versus screen. */
  hands: Record<Seat, Hand> | null;
  /** FighterState ids are the seats, so every BattleEvent `by` is a seat. Null with `hands`. */
  fighters: Record<Seat, FighterState> | null;
  /** This turn's locked picks (secret: publicView shows only that a seat is locked). */
  picks: Record<Seat, BattleAction | null>;
  /** When the current phase times out; null before start and once over. */
  deadline: number | null;
  /** Moves the AI made this match for a seat that let the clock run out; never reset. */
  timeouts: Record<Seat, number>;
  draft: DraftState | null;
  /** The last resolved turn, so a reconnect can show where the fight stands. */
  last: TurnOutcome | null;
  winner: Seat | null;
  reason: OverReason | null;
}

export interface StepResult {
  state: MatchState;
  effects: MatchEffect[];
  error?: string;
}

export interface StepOptions {
  /** Defaults to engine/timeline's planner, so the server and clients agree on every turn's length. */
  playbackMs?: PlaybackFn;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const isSeat = (s: unknown): s is Seat => s === "a" || s === "b";

/** A hand with the mode's rules on it: non-ranked modes play everything at the Tournament level, Gilded. */
function playedHand(hand: Hand, rules: MatchRules): Hand {
  return hand.map((c) =>
    c ? { id: c.id, level: rules.forceLevel ?? c.level, gilded: rules.gildAll || c.gilded } : null,
  );
}

function playedHands(hands: Record<Seat, Hand>, rules: MatchRules): Record<Seat, Hand> {
  return { a: playedHand(hands.a, rules), b: playedHand(hands.b, rules) };
}

/** A seat's kit: its hand, the fighter level's health (or tournament standardized HP), then the event's twist. */
function kitFor(hand: Hand, player: MatchPlayer, rules: MatchRules) {
  const hp =
    rules.forceHp !== undefined && rules.forceHp !== null
      ? rules.forceHp
      : rules.forceLevel === null
        ? fighterHealth(player.level)
        : 0;
  return eventKit(rules.event, { ...buildKit(hand), ...(hp ? { hp } : {}) });
}

function fightersFor(hands: Record<Seat, Hand>, players: Record<Seat, MatchPlayer>, rules: MatchRules): Record<Seat, FighterState> {
  return {
    a: newFighter("a", players.a.name, kitFor(hands.a, players.a, rules)),
    b: newFighter("b", players.b.name, kitFor(hands.b, players.b, rules)),
  };
}

/** Throws on a config no match can run from (a programmer error, not a player's). */
export function createMatch(config: MatchConfig): MatchState {
  if (!config.rules.draft) {
    if (!config.hands) throw new Error("createMatch: a mode without a draft needs both hands");
    fightersFor(playedHands(config.hands, config.rules), config.players, config.rules);
  }
  return {
    v: 0,
    config,
    startedAt: null,
    phase: config.rules.draft ? "draft" : "versus",
    turn: 0,
    hands: null,
    fighters: null,
    picks: { a: null, b: null },
    deadline: null,
    timeouts: { a: 0, b: 0 },
    draft: null,
    last: null,
    winner: null,
    reason: null,
  };
}

type Next = { state: MatchState; effects: MatchEffect[] } | string;

export function step(state: MatchState, input: MatchInput, opts: StepOptions = {}): StepResult {
  const next = reduce(state, input, opts);
  if (typeof next === "string") return { state, effects: [], error: next };
  return { state: { ...next.state, v: state.v + 1 }, effects: next.effects };
}

function reduce(state: MatchState, input: MatchInput, opts: StepOptions): Next {
  if (state.phase === "over") return "the match is over";
  if ((input.type === "draft-pick" || input.type === "pick" || input.type === "forfeit") && !isSeat(input.seat)) {
    return "no such seat";
  }
  if (input.type === "forfeit") return end(state, otherSeat(input.seat), "forfeit", []);
  if (input.type === "start") return state.startedAt === null ? start(state, input.now) : "the match has already started";
  if (state.startedAt === null) return "the match has not started";
  switch (input.type) {
    case "draft-pick":
      return draftPick(state, input.seat, input.choice, input.now);
    case "pick":
      return pick(state, input.seat, input.action, input.now, opts);
    case "tick":
      return tick(state, input.now, opts);
  }
}

function start(state: MatchState, now: number): Next {
  const kind = state.config.rules.draft;
  if (!kind) return versus({ ...state, startedAt: now }, state.config.hands!, now, []);
  const draft = createDraft(kind, state.config.seed);
  const deadline = now + state.config.rules.draftPickMs;
  return {
    state: { ...state, startedAt: now, phase: "draft", draft, deadline },
    effects: [...offerEffects(draft), { type: "deadline", at: deadline }],
  };
}

function offerEffects(draft: DraftState): MatchEffect[] {
  if (draft.kind === "give-take") {
    return [{ type: "draft-offer", seat: "both", round: draft.round, offer: offerFor(draft, "a"), chooser: giveTakeChooser(draft.round) }];
  }
  return SEATS.map((seat) => ({ type: "draft-offer", seat, round: draft.round, offer: offerFor(draft, seat) }));
}

/** The draft moved on: offer the next round, or reveal both hands on the versus screen. */
function afterDraftPicks(state: MatchState, draft: DraftState, roundBefore: number, now: number, effects: MatchEffect[]): Next {
  if (isDraftDone(draft)) {
    const hands = playedHands(draftHands(draft), state.config.rules);
    return versus({ ...state, draft }, hands, now, [...effects, { type: "draft-done", hands }], true);
  }
  if (draft.round === roundBefore) return { state: { ...state, draft }, effects };
  const deadline = now + state.config.rules.draftPickMs;
  return { state: { ...state, draft, deadline }, effects: [...effects, ...offerEffects(draft), { type: "deadline", at: deadline }] };
}

function versus(state: MatchState, hands: Record<Seat, Hand>, now: number, effects: MatchEffect[], applied = false): Next {
  const played = applied ? hands : playedHands(hands, state.config.rules);
  const deadline = now + state.config.rules.versusMs;
  return {
    state: { ...state, phase: "versus", hands: played, fighters: fightersFor(played, state.config.players, state.config.rules), deadline },
    effects: [...effects, { type: "deadline", at: deadline }],
  };
}

function draftPick(state: MatchState, seat: Seat, choice: number, now: number): Next {
  if (state.phase !== "draft" || !state.draft) return "not drafting now";
  const roundBefore = state.draft.round;
  const res = applyDraftPick(state.draft, seat, choice);
  if (res.error) return res.error;
  // Pick of Three is private: the other seat sees only the seal.
  const effects: MatchEffect[] = state.draft.kind === "pick3" ? [{ type: "locked", seat }] : [];
  return afterDraftPicks(state, res.draft, roundBefore, now, effects);
}

function pick(state: MatchState, seat: Seat, action: BattleAction, now: number, opts: StepOptions): Next {
  if (state.phase !== "pick" || !state.fighters) return "not picking now";
  if (state.picks[seat]) return "already locked this turn";
  if (!action || typeof action.kind !== "string" || !isLegal(state.fighters[seat], action)) return "that move is not available";
  const clean: BattleAction = action.kind === "card" ? { kind: "card", slot: action.slot } : { kind: action.kind };
  const picked: MatchState = {
    ...state,
    picks: { ...state.picks, [seat]: clean },
  };
  const effects: MatchEffect[] = [{ type: "locked", seat }];
  if (!picked.picks[otherSeat(seat)]) return { state: picked, effects };
  return resolve(picked, now, opts, effects);
}

function tick(state: MatchState, now: number, opts: StepOptions): Next {
  if (state.deadline === null || now < state.deadline) return "the deadline has not passed";
  const rules = state.config.rules;
  switch (state.phase) {
    case "draft": {
      let draft = state.draft!;
      const roundBefore = draft.round;
      for (const seat of awaitingSeats(draft)) draft = applyDraftPick(draft, seat, autoChoice(draft, seat)).draft;
      return afterDraftPicks(state, draft, roundBefore, now, []);
    }
    case "versus": {
      const deadline = now + rules.firstPickMs;
      return { state: { ...state, phase: "pick", turn: 1, deadline }, effects: [{ type: "deadline", at: deadline }] };
    }
    case "pick": {
      const picks = { ...state.picks };
      const timeouts = { ...state.timeouts };
      // Whoever let the clock run out has the AI play for them, so the duel keeps going while
      // they are away. `timeouts` counts these moves over the whole match, not in a row: a player
      // who idles every other turn would otherwise have the AI play half a ranked duel for them.
      for (const seat of SEATS) {
        if (picks[seat]) continue;
        picks[seat] = awayPick(state, seat);
        timeouts[seat] += 1;
      }
      const played = resolve({ ...state, picks, timeouts }, now, opts, []);
      // The AI's last move for them still plays (a knockout it lands stands), then the match is
      // forfeited for inactivity. Both seats out together: the AI must not fight on alone for both,
      // so the healthier fighter takes it (a seeded coin on a tie).
      const out = SEATS.filter((s) => rules.timeoutForfeit > 0 && timeouts[s] >= rules.timeoutForfeit);
      if (typeof played === "string" || out.length === 0 || played.state.phase === "over") return played;
      const winner = out.length === 1 ? otherSeat(out[0]) : healthier(played.state);
      return end(played.state, winner, "timeouts", played.effects.filter((e) => e.type !== "deadline"));
    }
    case "playback": {
      const deadline = now + rules.pickMs;
      return {
        state: { ...state, phase: "pick", turn: state.turn + 1, picks: { a: null, b: null }, deadline },
        effects: [{ type: "deadline", at: deadline }],
      };
    }
    default:
      return "nothing is waiting on a deadline";
  }
}

function resolve(state: MatchState, now: number, opts: StepOptions, effects: MatchEffect[]): Next {
  const fighters = clone(state.fighters!);
  const outcome = resolveTurn(fighters.a, fighters.b, state.picks.a!, state.picks.b!, turnRng(state.config.seed, state.turn), state.turn);
  const playbackMs = (opts.playbackMs ?? timelinePlaybackMs)(outcome);
  const played: MatchState = { ...state, fighters, last: outcome };
  const turnFx: MatchEffect[] = [...effects, { type: "turn", turn: state.turn, outcome, playbackMs }];
  if (outcome.over) {
    const reason: OverReason = outcome.decided?.decidedBy === "ko" ? "ko" : "decided";
    return end(played, outcome.winnerId as Seat, reason, turnFx);
  }
  const deadline = now + playbackMs;
  return { state: { ...played, phase: "playback", deadline }, effects: [...turnFx, { type: "deadline", at: deadline }] };
}

/** The seat with more health, a seeded coin on a tie. */
function healthier(state: MatchState): Seat {
  const { a, b } = state.fighters!;
  if (a.hp !== b.hp) return a.hp > b.hp ? "a" : "b";
  return seededRng(state.config.seed, "away-both", state.turn)() < 0.5 ? "a" : "b";
}

function end(state: MatchState, winner: Seat, reason: OverReason, effects: MatchEffect[]): Next {
  return {
    state: { ...state, phase: "over", deadline: null, winner, reason },
    effects: [...effects, { type: "over", winner, reason }],
  };
}

// ---- what a client may see ----------------------------------------------------------------

export interface DraftView {
  kind: DraftKind;
  round: number;
  /** What this viewer chooses from this round (Give and Take: the open pair, for everyone). */
  offer: CardId[];
  /** Give and Take: whose choice it is. */
  chooser?: Seat;
  /** Who has picked this round. */
  locked: Record<Seat, boolean>;
  /** Hands so far. Pick of Three shows only the viewer's own; Give and Take shows both. */
  hands: Record<Seat, Hand>;
}

export interface PublicMatchView {
  v: number;
  id: string;
  mode: ModeId;
  contentVersion: string;
  players: Record<Seat, MatchPlayer>;
  rules: MatchRules;
  viewer: Seat | null;
  started: boolean;
  phase: MatchPhase;
  turn: number;
  deadline: number | null;
  timeouts: Record<Seat, number>;
  hands: Record<Seat, Hand> | null;
  fighters: Record<Seat, FighterState> | null;
  /** That a seat has locked this turn, never what. */
  locked: Record<Seat, boolean>;
  /** The viewer's own locked pick this turn. */
  myPick: BattleAction | null;
  draft: DraftView | null;
  last: TurnOutcome | null;
  winner: Seat | null;
  reason: OverReason | null;
}

/** Never the seed, never the other seat's pick, and in Pick of Three never the other's draft. */
export function publicView(state: MatchState, viewer: Seat | null): PublicMatchView {
  const { config } = state;
  return clone({
    v: state.v,
    id: config.id,
    mode: config.mode,
    contentVersion: config.contentVersion,
    players: config.players,
    rules: config.rules,
    viewer,
    started: state.startedAt !== null,
    phase: state.phase,
    turn: state.turn,
    deadline: state.deadline,
    timeouts: state.timeouts,
    hands: state.hands,
    fighters: state.fighters,
    locked: { a: state.picks.a !== null, b: state.picks.b !== null },
    myPick: viewer ? state.picks[viewer] : null,
    draft: state.phase === "draft" && state.draft ? draftView(state.draft, viewer) : null,
    last: state.last,
    winner: state.winner,
    reason: state.reason,
  });
}

function draftView(draft: DraftState, viewer: Seat | null): DraftView {
  const waiting = awaitingSeats(draft);
  const locked = { a: !waiting.includes("a"), b: !waiting.includes("b") };
  const hands = draftHands(draft);
  if (draft.kind === "give-take") {
    return { kind: draft.kind, round: draft.round, offer: offerFor(draft, "a"), chooser: giveTakeChooser(draft.round), locked, hands };
  }
  const hidden: Hand = hands.a.map(() => null);
  return {
    kind: draft.kind,
    round: draft.round,
    offer: viewer ? offerFor(draft, viewer) : [],
    locked,
    hands: { a: viewer === "a" ? hands.a : hidden, b: viewer === "b" ? hands.b : hidden },
  };
}

// ---- bots (PLAN 7.2) ----------------------------------------------------------------------

/** A bot's move this turn: Ukiyo's policy, on its own seeded stream so the server can replay it. */
export function botPick(state: MatchState, seat: Seat, temperature: number, lookahead?: boolean): BattleAction {
  if (state.phase !== "pick" || !state.fighters) throw new Error("botPick: not picking now");
  const rng = seededRng(state.config.seed, "bot", state.turn, seat);
  const lvl = state.config.players[seat]?.level ?? 1;
  const useLookahead = lookahead ?? (lvl >= 5 || temperature <= 1.0);
  return chooseAction(state.fighters[seat], state.fighters[otherSeat(seat)], rng, temperature, useLookahead);
}

/**
 * The move the AI makes for a player whose clock ran out. A sensible move, played close to the
 * policy's best (temperature 1), on its own seeded stream so a replay from the seed makes it again.
 */
export const AWAY_TEMPERATURE = 1;

export function awayPick(state: MatchState, seat: Seat): BattleAction {
  if (state.phase !== "pick" || !state.fighters) throw new Error("awayPick: not picking now");
  const rng = seededRng(state.config.seed, "away", state.turn, seat);
  return chooseAction(state.fighters[seat], state.fighters[otherSeat(seat)], rng, AWAY_TEMPERATURE);
}

/** A bot's draft pick: the same card scoring a timeout uses. -1 when it owes no pick. */
export function botDraftChoice(state: MatchState, seat: Seat): number {
  return state.phase === "draft" && state.draft ? autoChoice(state.draft, seat) : -1;
}

// The daily duel's side of the 3D stage: who stands where, which arena, and one turn's cue plan.
// Pure and three-free, so the duel screen can plan and clock a turn before the stage chunk arrives
// (and the 2D fallback reads the same cues when there is no WebGL).
import { RIVAL, YOU, pickedHand, type Run } from '../../shared/daily/run';
import { planTurn } from '../../shared/engine/timeline';
import type { FighterState, TurnOutcome } from '../../shared/engine/turns';
import type { Hand } from '../../shared/engine/types';
import { handCard } from '../faces';
import { createPlayback } from './clock';
import type { ArenaId, CuePlan, FighterStatus, Playback, Side, StageProps, WandererId } from './contracts';
import { planCues } from './director';

/** Our FighterId to the stage's wanderer model: only the tanuki's id differs. */
export function wandererOf(fighter: string): WandererId {
  if (fighter === 'tanuki-trickster') return 'tanuki';
  const known: readonly WandererId[] = ['ronin', 'kunoichi', 'shrine-keeper', 'sumo', 'warrior-monk', 'kabuki-star', 'pearl-diver'];
  return (known as readonly string[]).includes(fighter) ? (fighter as WandererId) : 'ronin';
}

/** You are the Ronin, unless the day's rival is, then the Kunoichi: two of a kind never face off. */
export function yourWanderer(rival: WandererId): WandererId {
  return rival === 'ronin' ? 'kunoichi' : 'ronin';
}

/** The two arenas shipped (public/assets/arenas): even days on the bridge, odd days under Fuji. */
export const ARENAS: readonly ArenaId[] = ['nihonbashi', 'fuji'];

export function arenaFor(seed: string): ArenaId {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return ARENAS[Math.abs(h) % ARENAS.length];
}

export function stageFighters(rivalFighter: string, rivalName: string): StageProps['fighters'] {
  const far = wandererOf(rivalFighter);
  return { near: { name: 'You', wanderer: yourWanderer(far) }, far: { name: rivalName, wanderer: far } };
}

/** The lasting effects the stage draws on a body (engine effect id to stage status). */
const STATUS_OF: Partial<Record<string, FighterStatus>> = {
  poison: 'poison',
  hex: 'hex',
  oath: 'oath',
  'battle-cry': 'battle-cry',
  regen: 'regen',
};

export function statusesOf(f: Pick<FighterState, 'effects' | 'rally'> | null | undefined): FighterStatus[] {
  if (!f) return [];
  const out = new Set<FighterStatus>();
  for (const e of f.effects ?? []) {
    const s = STATUS_OF[e.from];
    if (s && e.turns !== 0) out.add(s);
  }
  if ((f.rally ?? 0) > 0) out.add('rally');
  return [...out];
}

export function statusesFor(run: Run): Record<Side, FighterStatus[]> {
  return { near: statusesOf(run.you), far: statusesOf(run.rival) };
}

function handOf(ids: readonly string[]): Hand {
  return ids.map((id) => (id ? handCard(id) : null));
}

/**
 * How far past its planned length a turn may run (a slow device drawing a frame a second) before
 * the screen lands it as if skipped. The clock's frames are capped at 100 ms each, so on such a
 * device a turn would otherwise stretch for ever.
 */
export const LATE_GRACE_MS = 1500;

/** What a turn needs besides its outcome: both hands, max health, and each id's health going in. */
export interface TurnSetup {
  hands: { you: readonly string[]; rival: readonly string[] };
  maxHp: { you: number; rival: number };
  before: Record<string, number>;
  reducedMotion: boolean;
}

function outcomePlan(outcome: TurnOutcome, s: TurnSetup): CuePlan {
  return planCues({
    beats: planTurn(outcome, { ids: [YOU, RIVAL] }),
    outcome,
    ids: { near: YOU, far: RIVAL },
    hands: { near: handOf(s.hands.you), far: handOf(s.hands.rival) },
    startHp: { near: s.before[YOU] ?? 0, far: s.before[RIVAL] ?? 0 },
    maxHp: { near: s.maxHp.you, far: s.maxHp.rival },
    reducedMotion: s.reducedMotion,
  });
}

/** How long a turn plays in real time: the director's own pace, beat for beat (engine/timeline.ts). */
export function turnLengthMs(outcome: TurnOutcome, s: TurnSetup): number {
  return outcomePlan(outcome, s).totalMs;
}

/**
 * One turn between YOU (near) and RIVAL (far), planned and on its clock. No run needed (tutorial).
 * It plays at the director's full pace, as the source app does: card reveal, dice, wind-up, the
 * hit, the number and the health bar, the waits, then a settle, about 6 to 8 s for a typical turn.
 * The budget is the plan's own length, so the clock only catches up what a hit-stop, a slow-motion
 * crit or a slow device's capped frames cost; it never squeezes a turn to fit a shorter time (an
 * earlier 3.4 s budget ran a typical turn up to 4x fast: "too fast to tell what's going on").
 */
export function outcomePlayback(outcome: TurnOutcome, s: TurnSetup, now: number): Playback {
  const plan = outcomePlan(outcome, s);
  return createPlayback(plan, now, plan.totalMs);
}

/** One played turn of the daily run. `before` is each id's health going in. */
export function turnPlayback(run: Run, rivalHand: readonly string[], outcome: TurnOutcome, before: Record<string, number>, reducedMotion: boolean, now: number): Playback {
  return outcomePlayback(
    outcome,
    { hands: { you: pickedHand(run), rival: rivalHand }, maxHp: { you: run.you?.maxHp ?? 0, rival: run.rival?.maxHp ?? 0 }, before, reducedMotion },
    now,
  );
}

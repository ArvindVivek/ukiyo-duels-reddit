// The daily duel's side of the 3D stage: who stands where, which arena, and one turn's cue plan.
// Pure and three-free, so the duel screen can plan and clock a turn before the stage chunk arrives
// (and the 2D fallback reads the same cues when there is no WebGL).
import { RIVAL, YOU, pickedHand, type Run } from '../../shared/daily/run';
import { planTurn } from '../../shared/engine/timeline';
import type { FighterState, TurnOutcome } from '../../shared/engine/turns';
import type { Hand } from '../../shared/engine/types';
import { handCard } from '../faces';
import { createPlayback } from './clock';
import type { ArenaId, FighterStatus, Playback, Side, StageProps, WandererId } from './contracts';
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
 * The longest a turn plays in real time. The director paces a turn for a two-player match (often
 * 5-8 s); a daily duel of a dozen turns reads better brisk, so the clock catches up to land a long
 * turn inside this (up to 4x, clock.ts MAX_CATCH_UP), while a short turn keeps its own pace.
 */
export const TURN_BUDGET_MS = 3400;

/** What a turn needs besides its outcome: both hands, max health, and each id's health going in. */
export interface TurnSetup {
  hands: { you: readonly string[]; rival: readonly string[] };
  maxHp: { you: number; rival: number };
  before: Record<string, number>;
  reducedMotion: boolean;
}

/** One turn between YOU (near) and RIVAL (far), planned and on its clock. No run needed (tutorial). */
export function outcomePlayback(outcome: TurnOutcome, s: TurnSetup, now: number): Playback {
  const plan = planCues({
    beats: planTurn(outcome, { ids: [YOU, RIVAL] }),
    outcome,
    ids: { near: YOU, far: RIVAL },
    hands: { near: handOf(s.hands.you), far: handOf(s.hands.rival) },
    startHp: { near: s.before[YOU] ?? 0, far: s.before[RIVAL] ?? 0 },
    maxHp: { near: s.maxHp.you, far: s.maxHp.rival },
    reducedMotion: s.reducedMotion,
  });
  return createPlayback(plan, now, Math.min(plan.totalMs, TURN_BUDGET_MS));
}

/** One played turn of the daily run. `before` is each id's health going in. */
export function turnPlayback(run: Run, rivalHand: readonly string[], outcome: TurnOutcome, before: Record<string, number>, reducedMotion: boolean, now: number): Playback {
  return outcomePlayback(
    outcome,
    { hands: { you: pickedHand(run), rival: rivalHand }, maxHp: { you: run.you?.maxHp ?? 0, rival: run.rival?.maxHp ?? 0 }, before, reducedMotion },
    now,
  );
}

// What the duel HUD shows while a turn plays, folded from the same cues the 3D stage plays, so a
// number pops as the blade lands and a health bar drops on the hit, never before. Pure.
import { TIMELINE_MS } from '../../shared/engine/timeline';
import type { BattleAction } from '../../shared/engine/turns';
import type { Cue, DieRead, NumberTone, Playback, Side, TitleId } from './contracts';

export type ShownNumber = { id: number; side: Side; value: number; tone: NumberTone; tag?: 'twin' };
export type ShownDie = { id: number; side: Side; face: number; read?: DieRead; at: number };

export type HudPlay = {
  /** Health as the cues have counted it down so far; null for a side no `hp` cue has touched yet. */
  hp: Record<Side, number | null>;
  revealed: Record<Side, BattleAction | null>;
  /** Playback time of the first reveal, for the cards' hold-then-tuck. */
  revealAt: number | null;
  numbers: ShownNumber[];
  caption: { id: number; text: string } | null;
  title: { id: number; title: TitleId; side?: Side; until: number } | null;
  dice: ShownDie[];
  /** Playback time the current cut scene's letterbox lifts. */
  cinemaUntil: number;
  /** Bumped on each hit taken, per side, so the portrait can shake once per blow. */
  hits: Record<Side, number>;
  winner: Side | null;
};

export const EMPTY_PLAY: HudPlay = {
  hp: { near: null, far: null },
  revealed: { near: null, far: null },
  revealAt: null,
  numbers: [],
  caption: null,
  title: null,
  dice: [],
  cinemaUntil: 0,
  hits: { near: 0, far: 0 },
  winner: null,
};

/** Numbers kept on screen at once; older ones have finished floating by the time a seventh lands. */
const MAX_NUMBERS = 6;
/** Dice kept: Loaded Dice throws three and keeps one, so a turn never needs more than four. */
const MAX_DICE = 4;

let seq = 0;

/** One cue folded in. `late` cues (a skip, or subscribing mid-turn) set state but spawn no animation. */
export function applyCue(s: HudPlay, cue: Cue, late = false): HudPlay {
  switch (cue.kind) {
    case 'hp':
      return { ...s, hp: { ...s.hp, [cue.side]: cue.hp } };
    case 'reveal':
      return { ...s, revealed: { ...s.revealed, [cue.side]: cue.action }, revealAt: s.revealAt ?? cue.at };
    case 'number': {
      if (late) return s;
      const n: ShownNumber = { id: ++seq, side: cue.side, value: cue.value, tone: cue.tone, tag: cue.tag };
      const hurt = cue.tone === 'damage' || cue.tone === 'crit' || cue.tone === 'poison' || cue.tone === 'glance';
      return { ...s, numbers: [...s.numbers, n].slice(-MAX_NUMBERS), hits: hurt ? { ...s.hits, [cue.side]: s.hits[cue.side] + 1 } : s.hits };
    }
    case 'caption':
      return { ...s, caption: { id: ++seq, text: cue.text } };
    case 'title':
      if (late && cue.title !== 'victory' && cue.title !== 'defeat' && cue.title !== 'flawless') return s;
      return { ...s, title: { id: ++seq, title: cue.title, side: cue.side, until: cue.at + cue.ms } };
    case 'dice':
      return { ...s, dice: [...s.dice, { id: ++seq, side: cue.side, face: cue.face, read: cue.read, at: cue.at }].slice(-MAX_DICE) };
    case 'cinema':
      return late ? s : { ...s, cinemaUntil: cue.at + cue.ms };
    case 'winner':
      return { ...s, winner: cue.side };
    default:
      return s;
  }
}

/** A store over one playback's cues for useSyncExternalStore. */
export function createHudStore(playback: Playback): { subscribe: (onChange: () => void) => () => void; get: () => HudPlay } {
  let state = EMPTY_PLAY;
  const listeners = new Set<() => void>();
  let unsub: (() => void) | null = null;
  return {
    get: () => state,
    subscribe(onChange) {
      listeners.add(onChange);
      unsub ??= playback.subscribe((cue, late) => {
        state = applyCue(state, cue, late);
        for (const fn of listeners) fn();
      });
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0) {
          unsub?.();
          unsub = null;
          state = EMPTY_PLAY;
        }
      };
    },
  };
}

export const TITLE_TEXT: Record<TitleId, { text: string; line?: string; tone: 'gold' | 'red' | 'muted' | 'white' }> = {
  begin: { text: 'Begin!', tone: 'white' },
  crit: { text: 'Critical!', tone: 'gold' },
  ko: { text: 'Knockout!', tone: 'red' },
  victory: { text: 'Victory', tone: 'gold' },
  defeat: { text: 'Defeat', tone: 'muted' },
  flawless: { text: 'Flawless', line: 'Won at full health', tone: 'gold' },
};

/**
 * How long a floating number stays up, in real ms (its CSS animation). 1.9s: it pops in over the
 * first 10%, holds at full strength to 72% (about 1.2s, long enough to read on a phone), then
 * drifts up and fades. At 1.3s it began fading the moment it appeared and was easy to miss.
 */
export const NUMBER_MS = 1900;
/**
 * How long the stage plays the card reveal, longer than the engine's beat (TIMELINE_MS.reveal,
 * 1.3s): the director stretches that beat to this and shifts every later beat by the difference,
 * so the turn's order is unchanged. 2.0s gives each played card about 1.6s at full strength; at
 * 1.3s the pair was readable for barely 1s, too short to take in two cards and the caption.
 */
export const STAGE_REVEAL_MS = Math.max(TIMELINE_MS.reveal, 2000);
/** How long the played cards take to fade out (the `.reveal` transition in index.css). */
export const REVEAL_FADE_MS = 320;
/**
 * How long both played cards hold big in the middle before they fade: timed so the fade ends with
 * the reveal beat, and the clash (a guard going up, a blow, the dice) never plays behind a card.
 */
export const REVEAL_HOLD_MS = STAGE_REVEAL_MS - REVEAL_FADE_MS;

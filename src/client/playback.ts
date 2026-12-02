// A turn's playback, decided away from React so it can be tested: the engine's own beat plan
// (engine/timeline.ts planTurn) turned into plain captions, floating numbers and the health each
// side shows after each beat. The bars move with the beats and always end on the engine's numbers.
import { attackDamage, PERK_LABEL, planTurn, type BlowCue, type ShownPick, type TurnBeat } from '../shared/engine/timeline';
import type { FighterState, TurnOutcome } from '../shared/engine/turns';
import { RIVAL, YOU } from '../shared/daily/run';

export type Float = { side: string; text: string; tone: 'hit' | 'heal' | 'block' | 'info' };

export type Step = {
  ms: number;
  phase: TurnBeat['phase'];
  /** The big line for this beat; null keeps the last one up. */
  caption: string | null;
  /** The picks to show face up (reveal beat only). */
  picks: ShownPick[] | null;
  floats: Float[];
  hp: Record<string, number>;
  /** Set on the verdict beat: the big word (KNOCKOUT, TIME…). */
  title: string | null;
};

/** Beats play a little faster than the TV pacing they were tuned for: a phone duel is read up close. */
export const PLAYBACK_SPEED = 0.7;
const MIN_STEP_MS = 280;

export type Names = { you: string; rival: string };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function pickName(p: ShownPick, f: FighterState | null): string {
  switch (p.action) {
    case 'strike':
      return 'Attack';
    case 'guard':
      return 'Defend';
    case 'tend':
      return 'Heal';
    case 'gamble':
      return 'Lucky Roll';
    default:
      return (p.slot !== undefined && f?.kit.cards[p.slot]?.name) || 'a card';
  }
}

function blowLine(b: BlowCue, name: (id: string) => string): string {
  const who = name(b.attacker);
  const foe = name(b.defender);
  if (b.smothered) return `${cap(who)} swing${b.attacker === YOU ? '' : 's'} into the smoke`;
  if (b.attack.kind === 'luck' && b.attack.self > 0) return `Lucky Roll backfires: ${who} lose${b.attacker === YOU ? '' : 's'} ${b.attack.self}`;
  const dmg = attackDamage(b.attack);
  const verb = b.crit ? 'crits' : b.attack.kind === 'swing' && b.attack.outcome === 'glance' ? 'glances' : 'hits';
  const what = b.attack.kind === 'luck' ? 'Lucky Roll' : b.attack.kind === 'swing' ? b.attack.weapon : 'Attack';
  const owner = b.attacker === YOU ? 'Your' : `${cap(who)}'s`;
  if (b.reflect) return `${owner} ${what} is mirrored back for ${b.reflect.damage}`;
  if (b.defence?.kind === 'guarded') return `${cap(foe)} block${b.defender === YOU ? '' : 's'} ${owner.toLowerCase() === 'your' ? 'your' : 'the'} ${what}`;
  if (b.defence?.kind === 'soaked') return `${owner} ${what} ${verb}: ${b.defence.guard} blocked, ${b.defence.through} through`;
  return `${owner} ${what} ${verb} for ${dmg}`;
}

/** What a blow takes off each side, as the player sees it land. */
function blowDamage(b: BlowCue): { side: string; amount: number }[] {
  if (b.smothered) return [];
  if (b.reflect) return [{ side: b.attacker, amount: b.reflect.damage }];
  if (b.attack.kind === 'luck' && b.attack.self > 0) return [{ side: b.attacker, amount: b.attack.self }];
  if (b.defence?.kind === 'guarded') return [];
  const amount = b.defence?.kind === 'soaked' ? b.defence.through : attackDamage(b.attack);
  return amount > 0 ? [{ side: b.defender, amount }] : [];
}

/**
 * The steps of one turn. `before` is each side's health going in; `fighters` (after the turn) name
 * the cards in the reveal. Every step carries the health to show; the last ones are the engine's.
 */
export function playbackSteps(
  outcome: TurnOutcome,
  before: Record<string, number>,
  names: Names,
  fighters: { you: FighterState | null; rival: FighterState | null },
): Step[] {
  const name = (id: string) => (id === YOU ? names.you : names.rival);
  const beats = planTurn(outcome, { ids: [YOU, RIVAL] });
  const hp = { ...before };
  const final = { ...outcome.hp };
  const hit = (side: string, n: number) => (hp[side] = Math.max(0, (hp[side] ?? 0) - n));
  const steps: Step[] = [];

  for (const b of beats) {
    let caption: string | null = null;
    let picks: ShownPick[] | null = null;
    let title: string | null = null;
    const floats: Float[] = [];
    switch (b.phase) {
      case 'slate':
        caption = `Turn ${b.turn}`;
        break;
      case 'reveal': {
        picks = b.picks;
        const mine = b.picks.find((p) => p.by === YOU);
        const theirs = b.picks.find((p) => p.by === RIVAL);
        caption = `You play ${mine ? pickName(mine, fighters.you) : 'nothing'}. ${cap(names.rival)} plays ${theirs ? pickName(theirs, fighters.rival) : 'nothing'}.`;
        break;
      }
      case 'hold':
        caption = b.holds
          .map((h) => `${cap(name(h.by))} ${h.pose === 'guard' ? (h.by === YOU ? 'raise a guard' : 'raises a guard') : h.by === YOU ? 'get ready to heal' : 'gets ready to heal'}`)
          .join('. ');
        break;
      case 'special':
        caption = `${cap(name(b.by))}: ${b.note}`;
        if (b.blast > 0) {
          const other = b.by === YOU ? RIVAL : YOU;
          hit(other, b.blast);
          floats.push({ side: other, text: `-${b.blast}`, tone: 'hit' });
        }
        break;
      case 'smothered':
        caption = `Smoke! ${cap(name(b.target))} cannot find a target`;
        break;
      case 'dice':
        caption = b.rolls
          .map((x) => (x.attack.kind === 'swing' || x.attack.kind === 'luck' ? `${cap(name(x.attacker))} roll${x.attacker === YOU ? '' : 's'} a ${x.attack.roll}` : ''))
          .filter(Boolean)
          .join('. ');
        break;
      case 'blows':
        caption = b.blows.map((x) => blowLine(x, name)).join('. ');
        for (const x of b.blows) {
          for (const d of blowDamage(x)) {
            hit(d.side, d.amount);
            floats.push({ side: d.side, text: `-${d.amount}`, tone: 'hit' });
          }
          if (x.defence?.kind === 'guarded') floats.push({ side: x.defender, text: 'Blocked', tone: 'block' });
        }
        break;
      case 'perk':
        caption = `${PERK_LABEL[b.perk]}${b.amount !== null ? ` ${b.amount}` : ''}`;
        break;
      case 'blast': {
        const other = b.by === YOU ? RIVAL : YOU;
        caption = `Firecracker: ${b.damage} damage to ${name(other)}`;
        hit(other, b.damage);
        floats.push({ side: other, text: `-${b.damage}`, tone: 'hit' });
        break;
      }
      case 'saved':
        caption = `${cap(name(b.by))} ${b.by === YOU ? 'hold' : 'holds'} on with 1 health`;
        hp[b.by] = Math.max(hp[b.by] ?? 0, 1);
        break;
      case 'mend':
        caption = b.heals.map((h) => `${cap(name(h.by))} heal${h.by === YOU ? '' : 's'} ${h.amount}`).join('. ');
        for (const h of b.heals) {
          hp[h.by] = (hp[h.by] ?? 0) + h.amount;
          floats.push({ side: h.by, text: `+${h.amount}`, tone: 'heal' });
        }
        break;
      case 'poison':
        caption = b.bites.map((p) => `Poison: ${name(p.on)} ${p.on === YOU ? 'lose' : 'loses'} ${p.damage}`).join('. ');
        for (const p of b.bites) {
          hit(p.on, p.damage);
          floats.push({ side: p.on, text: `-${p.damage}`, tone: 'hit' });
        }
        break;
      case 'extra':
        caption = `${b.label}${b.amount !== null ? ` ${b.amount}` : ''}`;
        break;
      case 'summary':
        caption = b.lines.join(' · ');
        Object.assign(hp, final);
        break;
      case 'overtime':
        caption = `Both fell! Both get back up on ${b.backOn ?? 'half'} health`;
        Object.assign(hp, final);
        break;
      case 'down':
        caption = `${cap(name(b.who))} ${b.who === YOU ? 'are' : 'is'} down`;
        break;
      case 'bothDown':
        caption = 'Both are down';
        break;
      case 'verdict':
        title = b.verdict.title;
        caption = b.verdict.reason;
        Object.assign(hp, final);
        break;
      case 'settle':
        Object.assign(hp, final);
        break;
    }
    steps.push({
      ms: Math.max(MIN_STEP_MS, Math.round(b.ms * PLAYBACK_SPEED)),
      phase: b.phase,
      caption,
      picks,
      floats,
      hp: { ...hp },
      title,
    });
  }
  if (steps.length) steps[steps.length - 1].hp = { ...final };
  return steps;
}

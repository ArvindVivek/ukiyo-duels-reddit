// Ported from ukiyo@27cfd27 (lib/phaser/stage/fightTimeline.ts, with the pairing from
// lib/phaser/battle/turnScript.ts and the verdict from lib/game/verdict.ts inlined), re-tuned
// for online duels (PLAN 1.2, 7.3).
/**
 * timeline — one resolved turn as a strict sequence of beats.
 *
 * The 3D client's Director takes a turn's engine events, runs them through `planTurn` to get
 * beats, then through its cue resolver (client/three/fx/cues.ts) to get clips, VFX, sound and
 * camera. The server runs the same planner (`playbackMs`) to decide when the next pick opens, so
 * both clients and the server agree on how long a turn takes to watch.
 *
 * The order is Ukiyo's: what the fighters CHOSE happens together, what it CAUSED plays as a
 * cascade in the order the engine resolved it:
 *
 *   slate → both cards flip → guards and mends raised → abilities, one at a time
 *     → smoke → the dice tumble and hold → the blows (the first lands, the second trails it,
 *       a mirror answers) → Gilded perks → firecracker → saved → heals → poison
 *   → overtime → down (or both down) → verdict → settle
 *
 * DUEL PACING (PLAN 1.2): Ukiyo's room-reading rule (2.5s per number, a 28s cap) was for a TV
 * across a living room. A duel player is watching their own phone, so a turn is told step by step,
 * slow enough to follow each thing as it happens (the owner, 2026-10-26: "slow it down to show each
 * step"): a plain trade plays in about 7s and no turn, however crowded, plays longer than
 * `PLAYBACK_CAP_MS`. A crowded turn first gathers its end-of-turn consequences onto one summary
 * card (nothing is dropped, only gathered); if it is still over, every beat is shortened by the
 * same factor. The finale (the knockout, the verdict and the last settle) sits outside the cap: no
 * pick follows it, so the victory cut scene always plays in full.
 *
 * THE FINISHING BLOW: when a blow knocks the loser out, that blow IS the cut scene (a wind-up, the
 * strike in slow motion, the fall), played last among the blows; the `down` beat then only lets
 * the fall settle under the title. Nothing is shown twice.
 *
 * Every `ms` here is WALL-CLOCK time: hit-stop and slow motion are already inside the beat that
 * uses them, so the sum of the beats is exactly what `playbackMs` returns.
 *
 * PURE: imports only engine/, no randomness, no clock. The same outcome always gives the same beats.
 */

import { getItem } from "./items";
import { MAX_TURNS, type ActionKind, type BattleEvent, type BoutDecision, type DecidedBy, type SpecialId, type TurnOutcome } from "./turns";
import type { GildedPerk, PlaybackFn } from "./types";

/**
 * The longest a turn may play, whatever happens in it (PLAN 1.2: Ukiyo's TV cap was 28s). 14s keeps
 * the crowdedest turn under the 12s pick that follows it plus a breath, and a median match near 4 min.
 */
export const PLAYBACK_CAP_MS = 14_000;

/** Every duration the planner uses, in ms. One table, so the budget is auditable. */
export const TIMELINE_MS = {
  /** "TURN 3" stamped on the scroll: the line between one turn and the next. */
  slate: 500,
  /** Both picked cards flip together and are read; they are gone before the dice are thrown. */
  reveal: 1_300,
  /** A fighter who threw nothing raises their guard or readies their mend (both at once). */
  hold: 700,
  /**
   * One ability's scene: the cast on the caster, the effect crossing to whom it is for, and it
   * landing there, with its words read before the next thing starts. 2.6s gives the cast and the
   * landing about a second each (at 1.5s the landing was cut off by the next beat).
   */
  special: 2_600,
  /**
   * What a Firecracker adds to its ability beat: the fuse spitting in the hand, the lob, and the
   * burst on the foe held long enough to read its damage number (3.3s in all).
   */
  blastLead: 700,
  /**
   * Loaded Dice: the dice weighed in the palm, both throws one after the other, then the better one
   * marked. Replaces `special`; the extra 0.8s over the old 2.2s is the wind-up before the throw.
   */
  loaded: 3_000,
  /** A swing swallowed by smoke. Pictures only, nothing to read. */
  smothered: 800,
  /** Both dice tumble at once beside their throwers; the faces are up the moment it ends. */
  tumble: 900,
  /** The settled faces, each with what it means (Crit, Half), before any blow can land on them. */
  faceHold: 1_200,
  /** From a blow starting to it landing (a lunge, a thrown kunai, an arrow). */
  impact: 380,
  /** A number popping into place. */
  pop: 250,
  /** How long a landed number stays up before the next thing may cover it. */
  read: 1_200,
  /** How far the second blow trails the first: the first has landed and been read before it starts. */
  stagger: 1_100,
  /** A mirror's reflection, after the blow it answers. */
  answer: 700,
  /** The freeze on each landed blow. */
  hitStop: 120,
  /**
   * A crit's (or the finishing blow's) wind-up, before its blow lands: the cut to the attacker, the
   * coil held in slow motion, the flash. Long enough to see what is coming.
   */
  windup: 750,
  /** A crit after it lands: the impact frame, the push in, slow motion and the "Critical" title. */
  crit: 1_200,
  /**
   * The finishing blow after it lands, in place of a crit's: the impact in slow motion, the ground
   * cam circling, the loser falling and the knockout title settling. Never followed by a separate down beat.
   */
  finisher: 2_400,
  /** One Gilded perk firing (thorns, echo, toll…): its gold flash and its number. */
  perk: 800,
  /**
   * A Firecracker that was not played as an ability beat (a fallback; the engine pairs them): the
   * throw, its flight and the burst on the foe, with the number read (the lob alone is 0.56s).
   */
  blast: 1_700,
  /**
   * The Lucky Charm saving someone on 1: the light gathering into the charm, its shatter, and the
   * health left read over the fighter's stand. 1.8s; at 1.3s the shatter had no room before it.
   */
  saved: 1_800,
  /** Every end-of-turn heal, together. */
  mend: 1_200,
  /** Every poison tick, together. */
  poison: 1_100,
  /** An event kind this build does not know: a flash and its words, never silence. */
  extra: 900,
  /** A crowded turn's gathered consequences, on one card. */
  summary: 1_400,
  /** Both fell: the lantern-light revival and both bars refilling to half. */
  overtime: 2_200,
  /** A knockout the finishing blow already played: the fall settles under the "Knockout" title. */
  fall: 1_600,
  /** A knockout with no blow to play it (poison, a firecracker, thorns): the burst and the fall. */
  down: 2_400,
  /** Both fall together on the last turn. */
  bothDown: 2_800,
  /**
   * The victory cut scene: the winner's hero shot and pose, the loser down, the title. The full
   * results screen follows the turn.
   */
  verdict: 3_400,
  /** Health bars reconcile, cards go back to rest, cooldowns tick. */
  settle: 500,
} as const;

// ---- the pairing (Ukiyo's turnScript) ---------------------------------------------------------

export type AttackEvent = Extract<BattleEvent, { kind: "swing" | "strike" | "luck" }>;
export type DefenceEvent = Extract<BattleEvent, { kind: "guarded" | "soaked" }>;
export type ReflectEvent = Extract<BattleEvent, { kind: "reflect" }>;
export type PerkEvent = Extract<BattleEvent, { kind: "perk" }>;

/** Perks that ride on the attacker's blow, and on the defender's guard. */
const ATTACK_PERKS: readonly GildedPerk[] = ["sunder", "twin", "echo", "flow"];
const GUARD_PERKS: readonly GildedPerk[] = ["thorns", "toll"];

/** One fighter's blow with the answer it met. */
export interface Exchange {
  attacker: string;
  defender: string;
  attack: AttackEvent;
  /** The defender's guard, if one was up. NOTE: `guarded.by` / `soaked.by` name the DEFENDER. */
  defence: DefenceEvent | null;
  /** The defender's mirror sending the whole blow back. */
  reflect: ReflectEvent | null;
  /** The defender threw smoke this turn, so the blow found nothing. */
  smothered: boolean;
  /** A crit: a weapon's bite (a 6, or a 5 on a keen edge). */
  crit: boolean;
  /** Gilded perks this blow set off, on either side (a sunder crack, the guard's thorns). */
  perks: PerkEvent[];
}

function isAttack(e: BattleEvent): e is AttackEvent {
  return e.kind === "swing" || e.kind === "strike" || e.kind === "luck";
}

/** What a blow landed for: the Lucky Roll carries it as `add`. */
export function attackDamage(e: AttackEvent): number {
  return e.kind === "luck" ? e.add : e.damage;
}

/**
 * Pair every attack with the defence that answered it, by `by` and never by array position (a
 * defence's `by` is the DEFENDER: the easiest thing in this file to get backwards).
 */
export function exchanges(events: readonly BattleEvent[], ids: readonly string[]): Exchange[] {
  const other = (id: string) => ids.find((x) => x !== id) ?? id;
  const defences = events.filter((e): e is DefenceEvent => e.kind === "guarded" || e.kind === "soaked");
  const reflects = events.filter((e): e is ReflectEvent => e.kind === "reflect");
  const perks = events.filter((e): e is PerkEvent => e.kind === "perk");
  const used = new Set<BattleEvent>();
  const smokedAt = new Set(events.flatMap((e) => (e.kind === "smothered" ? [e.target] : [])));
  const take = <T extends BattleEvent>(xs: T[], test: (x: T) => boolean): T | null => {
    const hit = xs.find((x) => !used.has(x) && test(x)) ?? null;
    if (hit) used.add(hit);
    return hit;
  };

  return events.filter(isAttack).map((attack) => {
    const attacker = attack.by;
    const defender = other(attacker);
    const defence = take(defences, (d) => d.by === defender);
    const reflect = take(reflects, (r) => r.by === defender);
    const mine: PerkEvent[] = [];
    // A swing's own perks (and a twin's second blow) are the attacker's; thorns and toll belong
    // to the guard that met it. Each perk event is claimed once, by the first blow it fits.
    for (const p of perks) {
      if (used.has(p)) continue;
      const fits =
        (attack.kind === "swing" && p.by === attacker && ATTACK_PERKS.includes(p.perk)) ||
        (defence !== null && p.by === defender && GUARD_PERKS.includes(p.perk));
      if (fits) {
        used.add(p);
        mine.push(p);
      }
    }
    return {
      attacker,
      defender,
      attack,
      defence,
      reflect,
      smothered: smokedAt.has(attacker),
      // A bite into smoke lands nothing, so it gets no crit staging.
      crit: attack.kind === "swing" && attack.outcome === "bite" && !smokedAt.has(attacker),
      perks: mine,
    };
  });
}

/** Does this attack roll a die the player should watch? */
export function rollsDie(x: Exchange): boolean {
  return x.attack.kind === "swing" || x.attack.kind === "luck";
}

type LuckEvent = Extract<BattleEvent, { kind: "luck" }>;

/**
 * A Loaded Dice throw's two faces and which counted, or null for a plain Lucky Roll (and for
 * anything malformed: the kept face must be the event's `roll`, so the dice and the blow agree).
 */
export function loadedPair(e: LuckEvent): { rolls: [number, number]; kept: 0 | 1 } | null {
  const r = e.rolls;
  const k = e.kept;
  if (!Array.isArray(r) || r.length !== 2 || (k !== 0 && k !== 1)) return null;
  if (!r.every((f) => Number.isInteger(f) && f >= 1 && f <= 6)) return null;
  if (r[k] !== e.roll) return null;
  return { rolls: [r[0], r[1]], kept: k };
}

// ---- the verdict (Ukiyo's verdict.ts, trimmed to what a duel shows) -----------------------------

/** What finished a knockout: who threw it (null for poison), with what, for how much. */
export interface FinalBlow {
  by: string | null;
  what: string;
  amount: number;
}

export interface Verdict {
  kind: DecidedBy;
  turn: number;
  maxTurns: number;
  winnerId: string;
  loserId: string;
  /** The big word: KNOCKOUT, DOUBLE KNOCKOUT, TIME, TIED, TIED AGAIN. */
  title: string;
  /** The rule and the numbers, one short plain sentence, no names. */
  reason: string;
  finalBlow: FinalBlow | null;
}

/** "8 vs 7", winner first. */
function vs(values: Record<string, number> | undefined, first: string, second: string): string {
  return `${values?.[first] ?? 0} vs ${values?.[second] ?? 0}`;
}

/** The last thing that took health off `loserId` this turn, as the player saw it land. */
export function finalBlowOn(events: readonly BattleEvent[], loserId: string): FinalBlow | null {
  let blow: FinalBlow | null = null;
  const guard = events.find((g) => (g.kind === "soaked" || g.kind === "guarded") && g.by === loserId);
  const through = (damage: number) =>
    guard?.kind === "guarded" ? 0 : guard?.kind === "soaked" ? guard.through : damage;
  for (const e of events) {
    if (e.kind === "swing" && e.by !== loserId) {
      const n = through(e.damage);
      if (n > 0) blow = { by: e.by, what: getItem(e.weapon)?.name ?? "a weapon", amount: n };
    } else if (e.kind === "strike" && e.by !== loserId) {
      const n = through(e.damage);
      if (n > 0) blow = { by: e.by, what: "Attack", amount: n };
    } else if (e.kind === "luck") {
      if (e.by !== loserId && e.add > 0) blow = { by: e.by, what: "Lucky Roll", amount: e.add };
      else if (e.by === loserId && e.self > 0) blow = { by: e.by, what: "Lucky Roll", amount: e.self };
    } else if (e.kind === "blast" && e.by !== loserId && e.damage > 0) {
      blow = { by: e.by, what: "Firecracker", amount: e.damage };
    } else if (e.kind === "reflect" && e.by !== loserId && e.damage > 0) {
      blow = { by: e.by, what: "Mirror Charm", amount: e.damage };
    } else if (e.kind === "perk" && e.perk === "thorns" && e.by !== loserId && (e.amount ?? 0) > 0) {
      blow = { by: e.by, what: "Thorns", amount: e.amount ?? 0 };
    } else if (e.kind === "poison" && e.on === loserId && e.damage > 0) {
      blow = { by: null, what: "Poison", amount: e.damage };
    }
  }
  return blow;
}

/** The decision this turn records: the outcome's own, or the `decided` event's. */
export function decisionOf(outcome: Pick<TurnOutcome, "events" | "decided">): BoutDecision | null {
  if (outcome.decided) return outcome.decided;
  const d = outcome.events.find((e): e is Extract<BattleEvent, { kind: "decided" }> => e.kind === "decided");
  return d && typeof d.winner === "string" && typeof d.loser === "string" ? d : null;
}

/** How the match ended this turn, or null when it goes on (overtime included). */
export function verdictOf(outcome: TurnOutcome, ids: readonly string[], maxTurns = MAX_TURNS): Verdict | null {
  const { events, turn } = outcome;
  if (events.some((e) => e.kind === "overtime")) return null;
  const base = { turn, maxTurns };
  const d = decisionOf(outcome);
  if (!d) {
    // No decision record: a knockout is still a knockout.
    const down = events.find((e): e is Extract<BattleEvent, { kind: "down" }> => e.kind === "down");
    if (!down) return null;
    const winnerId = outcome.winnerId ?? ids.find((id) => id !== down.who) ?? down.who;
    const blow = finalBlowOn(events, down.who);
    return { ...base, kind: "ko", winnerId, loserId: down.who, title: "KNOCKOUT", reason: koReason(blow), finalBlow: blow };
  }
  const w = d.winner;
  const l = d.loser;
  const out = (kind: DecidedBy, title: string, reason: string, finalBlow: FinalBlow | null = null): Verdict => ({
    ...base,
    kind,
    winnerId: w,
    loserId: l,
    title,
    reason,
    finalBlow,
  });
  switch (d.decidedBy) {
    case "ko": {
      const blow = finalBlowOn(events, l);
      return out("ko", "KNOCKOUT", koReason(blow), blow);
    }
    case "double-ko": {
      const by = d.tiebreak ?? "health";
      const reason =
        by === "health"
          ? `Both down on the last turn. Health at its start: ${vs(d.health, w, l)}`
          : by === "damage"
            ? `Both down on the last turn, level on health. Damage dealt: ${vs(d.dealt, w, l)}`
            : "Both down on the last turn, level on health and damage. Coin flip";
      return out("double-ko", "DOUBLE KNOCKOUT", reason);
    }
    case "cap-health":
      return out("cap-health", "TIME", `Turn ${turn} of ${maxTurns}. More health left: ${vs(d.health, w, l)}`);
    case "cap-damage":
      return out("cap-damage", "TIED", `Level on health ${vs(d.health, w, l)}. More damage dealt: ${vs(d.dealt, w, l)}`);
    case "cap-coin":
      return out("cap-coin", "TIED AGAIN", `Level on health ${vs(d.health, w, l)} and damage dealt. Coin flip`);
    default:
      return out("ko", "DECIDED", "Decided");
  }
}

function koReason(blow: FinalBlow | null): string {
  return blow ? `Final blow: ${blow.what}, ${blow.amount}` : "Down to 0";
}

/** True when nobody was knocked out: the turn cap decided it. */
export function isTimeVerdict(v: Pick<Verdict, "kind"> | null | undefined): boolean {
  return v?.kind === "cap-health" || v?.kind === "cap-damage" || v?.kind === "cap-coin";
}

// ---- beats ---------------------------------------------------------------------------------------

/** What a fighter chose, as their flipped card shows it (a bought card by its slot). */
export interface ShownPick {
  by: string;
  action: ActionKind;
  slot?: number;
}

/** One blow inside the blows beat. `at` and `lands` are ms from the start of that beat. */
export interface BlowCue extends Exchange {
  at: number;
  /**
   * A crit's or the finishing blow's wind-up (TIMELINE_MS.windup, scaled with the turn), 0 for any
   * other blow: the swing starts at `at + windup`.
   */
  windup: number;
  lands: number;
  /** The blow that knocks the loser out: played last, as the knockout cut scene (TIMELINE_MS.finisher). */
  finisher: boolean;
}

export type TurnBeat =
  | { phase: "slate"; ms: number; turn: number }
  | { phase: "reveal"; ms: number; picks: ShownPick[] }
  /** Whoever threw nothing and played no ability holds: a guard raised, or a mend readied. */
  | { phase: "hold"; ms: number; holds: { by: string; pose: "guard" | "mend" }[] }
  | {
      phase: "special";
      ms: number;
      by: string;
      effect: SpecialId;
      note: string;
      /** A Firecracker's damage, landing inside this beat. 0 otherwise. */
      blast: number;
      /** Loaded Dice: both throws and the one kept, played inside this beat. */
      loaded: { rolls: [number, number]; kept: 0 | 1 } | null;
      /** A Gilded ability's surge (Rally n), shown on the plate. Null otherwise. */
      surge: number | null;
    }
  | { phase: "smothered"; ms: number; by: string; target: string }
  | { phase: "dice"; ms: number; rolls: Exchange[] }
  | { phase: "blows"; ms: number; blows: BlowCue[] }
  | { phase: "perk"; ms: number; by: string; perk: GildedPerk; amount: number | null; target: string | null; slot: number | null }
  | { phase: "blast"; ms: number; by: string; damage: number }
  | { phase: "saved"; ms: number; by: string }
  | { phase: "mend"; ms: number; heals: { by: string; amount: number; drained: boolean }[] }
  | { phase: "poison"; ms: number; bites: { on: string; damage: number }[] }
  | { phase: "extra"; ms: number; who: string | null; label: string; amount: number | null }
  | { phase: "summary"; ms: number; lines: string[] }
  /** Both fell: both get back up on `backOn` (half health), and the match goes on. */
  | { phase: "overtime"; ms: number; backOn: number | null }
  /** `finished`: the finishing blow already played the cut scene, so this is the fall settling (TIMELINE_MS.fall). */
  | { phase: "down"; ms: number; who: string; finished: boolean }
  | { phase: "bothDown"; ms: number; by: string[] }
  | { phase: "verdict"; ms: number; verdict: Verdict }
  | { phase: "settle"; ms: number };

export type TurnPhase = TurnBeat["phase"];

export interface PlanOptions {
  /** The two fighters, seat A first. Default: the order of the `played` events, then `hp`'s keys. */
  ids?: readonly string[];
  maxTurns?: number;
}

/** Every event kind the planner places on purpose; anything else becomes an `extra` beat. */
const KNOWN = new Set<string>([
  "played",
  "swing",
  "strike",
  "luck",
  "guarded",
  "soaked",
  "mend",
  "special",
  "smothered",
  "poison",
  "reflect",
  "blast",
  "saved",
  "perk",
  "overtime",
  "decided",
  "down",
]);

/** The fighters in a turn, seat A first. */
export function fightersOf(outcome: Pick<TurnOutcome, "events" | "hp">): string[] {
  const ids: string[] = [];
  for (const e of outcome.events) if (e.kind === "played" && !ids.includes(e.by)) ids.push(e.by);
  for (const id of Object.keys(outcome.hp ?? {})) if (!ids.includes(id)) ids.push(id);
  return ids;
}

/** A field off an event this build has never heard of, so a new mechanic is at least visible. */
function looseField(e: unknown, ...names: string[]): unknown {
  const rec = e as Record<string, unknown>;
  for (const n of names) if (rec[n] !== undefined) return rec[n];
  return undefined;
}

/** The whole turn, in order, inside `PLAYBACK_CAP_MS`. */
export function planTurn(outcome: TurnOutcome, opts: PlanOptions = {}): TurnBeat[] {
  const { events } = outcome;
  const ids = opts.ids ?? fightersOf(outcome);
  const ms = TIMELINE_MS;
  const picks: ShownPick[] = events.flatMap((e) =>
    e.kind === "played" ? [e.slot !== undefined ? { by: e.by, action: e.action, slot: e.slot } : { by: e.by, action: e.action }] : [],
  );
  const beats: TurnBeat[] = [
    { phase: "slate", ms: ms.slate, turn: outcome.turn },
    { phase: "reveal", ms: ms.reveal, picks },
  ];

  const claimed = new Set<BattleEvent>();
  const ex = exchanges(events, ids);
  for (const x of ex) for (const p of x.perks) claimed.add(p);

  // Whoever threw nothing and played no ability held something up: it goes up before the blows
  // land into it. A drained mend belongs to the swing, so a held mend is read off the pick.
  const abilityBy = new Set(events.flatMap((e) => (e.kind === "special" && e.effect !== "gamble" ? [e.by] : [])));
  const holds: { by: string; pose: "guard" | "mend" }[] = [];
  for (const id of ids) {
    if (ex.some((x) => x.attacker === id) || abilityBy.has(id)) continue;
    const pick = picks.find((p) => p.by === id);
    const mends = pick ? pick.action === "tend" : events.some((e) => e.kind === "mend" && e.by === id);
    // A bought card names only its slot: a mend it was if it healed this turn.
    const cardMend = pick?.action === "card" && events.some((e) => e.kind === "mend" && e.by === id);
    holds.push({ by: id, pose: mends || cardMend ? "mend" : "guard" });
  }
  if (holds.length > 0) beats.push({ phase: "hold", ms: ms.hold, holds });

  // Abilities, seat A first. The Lucky Roll's own `special` is staged by its die.
  for (const id of ids) {
    for (const e of events) {
      if (e.kind === "special" && e.by === id && e.effect !== "gamble") {
        const blast =
          e.effect === "firecracker"
            ? events.find((b): b is Extract<BattleEvent, { kind: "blast" }> => b.kind === "blast" && b.by === id && !claimed.has(b))
            : undefined;
        if (blast) claimed.add(blast);
        const surge = events.find((p): p is PerkEvent => p.kind === "perk" && p.perk === "surge" && p.by === id && !claimed.has(p));
        if (surge) claimed.add(surge);
        const luck = e.effect === "loaded-die" ? events.find((l): l is LuckEvent => l.kind === "luck" && l.by === id) : undefined;
        const loaded = luck ? loadedPair(luck) : null;
        beats.push({
          phase: "special",
          ms: Math.max(ms.special + (blast ? ms.blastLead : 0), loaded ? ms.loaded : 0),
          by: id,
          effect: e.effect,
          note: e.note,
          blast: blast?.damage ?? 0,
          loaded,
          surge: surge ? (surge.amount ?? 0) : null,
        });
      } else if (e.kind === "smothered" && e.by === id) {
        beats.push({ phase: "smothered", ms: ms.smothered, by: id, target: e.target });
      }
    }
  }

  const rolled = ex.filter(rollsDie);
  if (rolled.length > 0) beats.push({ phase: "dice", ms: ms.tumble + ms.faceHold, rolls: rolled });
  const verdict = verdictOf(outcome, ids, opts.maxTurns);
  const fin = finisherOf(ex, verdict);
  if (ex.length > 0) {
    // The finishing blow plays last, so the fight's other blow has landed before the cut scene.
    const order = fin < 0 ? ex : [...ex.filter((_, i) => i !== fin), ex[fin]];
    // A crit (and the finisher) winds up before it lands, and pushes every blow behind it back by as much.
    let windups = 0;
    const blows: BlowCue[] = order.map((x, i) => {
      const finisher = fin >= 0 && i === order.length - 1;
      const at = i * ms.stagger + windups;
      const windup = x.crit || finisher ? ms.windup : 0;
      windups += windup;
      return { ...x, at, windup, lands: at + windup + ms.impact, finisher };
    });
    const end = Math.max(...blows.map((b) => b.lands + (b.reflect && b.reflect.damage > 0 ? ms.answer : 0) + ms.pop + ms.read));
    const crits = blows.filter((b) => b.crit && !b.finisher).length;
    beats.push({ phase: "blows", ms: end + ex.length * ms.hitStop + crits * ms.crit + (fin >= 0 ? ms.finisher : 0), blows });
  }

  // THE CONSEQUENCES, in the order the engine applied them.
  // Rule: once a fighter is knocked out, nothing else plays (no post-KO heals/ticks/re-pans),
  // then the single knockout cut scene → victory → result.
  if (fin < 0) {
    for (const e of events) {
      if (e.kind === "perk" && !claimed.has(e)) {
        beats.push({
          phase: "perk",
          ms: ms.perk,
          by: e.by,
          perk: e.perk,
          amount: e.amount ?? null,
          target: e.target ?? null,
          slot: e.slot ?? null,
        });
      }
    }
    // A blow's perks still get their own beat when they leave a number to read (thorns' damage,
    // echo's rally, toll's longer rest); a sunder or a twin is seen on the blow itself.
    for (const x of ex) {
      for (const p of x.perks) {
        if (p.perk === "sunder" || p.perk === "twin") continue;
        beats.push({ phase: "perk", ms: ms.perk, by: p.by, perk: p.perk, amount: p.amount ?? null, target: p.target ?? null, slot: p.slot ?? null });
      }
    }
    for (const e of events) {
      if (e.kind === "blast" && !claimed.has(e)) beats.push({ phase: "blast", ms: ms.blast, by: e.by, damage: e.damage });
    }
    for (const e of events) {
      if (KNOWN.has(e.kind)) continue;
      const who = looseField(e, "by", "on", "who");
      const amount = looseField(e, "damage", "amount", "n");
      const note = looseField(e, "note");
      const label = typeof note === "string" ? note : String((e as { kind: string }).kind).toUpperCase();
      beats.push({
        phase: "extra",
        ms: ms.extra,
        who: typeof who === "string" ? who : null,
        label,
        amount: typeof amount === "number" ? amount : null,
      });
    }
    for (const e of events) if (e.kind === "saved") beats.push({ phase: "saved", ms: ms.saved, by: e.by });
    // A swing that drained also writes a mend: then the weapon did the healing.
    const heals = events.flatMap((e) =>
      e.kind === "mend" ? [{ by: e.by, amount: e.amount, drained: events.some((s) => s.kind === "swing" && s.by === e.by) }] : [],
    );
    const bites = events.flatMap((e) => (e.kind === "poison" ? [{ on: e.on, damage: e.damage }] : []));
    if (heals.length > 0) beats.push({ phase: "mend", ms: ms.mend, heals });
    if (bites.length > 0) beats.push({ phase: "poison", ms: ms.poison, bites });
  }

  // THE ENDING. Overtime comes last, because the engine calls it last. A match the turn cap
  // decided has no fall: nobody was hit to 0, so a fall would be a lie; the verdict says TIME.
  if (events.some((e) => e.kind === "overtime")) {
    const left = ids[0];
    beats.push({ phase: "overtime", ms: ms.overtime, backOn: left !== undefined ? (outcome.hp?.[left] ?? null) : null });
  }
  if (verdict?.kind === "double-ko") {
    beats.push({ phase: "bothDown", ms: ms.bothDown, by: [...ids] });
  } else if (!isTimeVerdict(verdict)) {
    for (const e of events) {
      if (e.kind !== "down") continue;
      // If a blow finished this loser, the finisher in `blows` was the single knockout cut scene:
      // never add a separate down beat after it.
      if (fin >= 0 && e.who === verdict?.loserId) continue;
      beats.push({ phase: "down", ms: ms.down, who: e.who, finished: false });
    }
  }
  if (verdict) beats.push({ phase: "verdict", ms: ms.verdict, verdict });
  beats.push({ phase: "settle", ms: ms.settle });

  return fitToCap(beats);
}

/** What a finishing blow's `FinalBlow.what` is when no blow of the blows beat threw it. */
const NOT_A_BLOW = new Set(["Firecracker", "Mirror Charm", "Thorns", "Poison"]);

/**
 * Which exchange knocked the loser out, or -1: a knockout (not a double one, not the turn cap)
 * whose final blow was a swing, an Attack or a Lucky Roll (a self-inflicted one included).
 */
function finisherOf(ex: readonly Exchange[], verdict: Verdict | null): number {
  const blow = verdict?.kind === "ko" ? verdict.finalBlow : null;
  if (!blow || blow.by === null || NOT_A_BLOW.has(blow.what)) return -1;
  for (let i = ex.length - 1; i >= 0; i--) if (ex[i].attacker === blow.by && !ex[i].smothered) return i;
  return -1;
}

/** The beats a summary card may gather: consequences read after the blows. */
const GATHERABLE = new Set<TurnPhase>(["perk", "blast", "extra", "saved", "mend", "poison"]);

/** One gathered beat in plain words. */
function summaryLines(b: TurnBeat): string[] {
  switch (b.phase) {
    case "perk":
      return [b.amount !== null ? `${PERK_LABEL[b.perk]} ${b.amount}` : PERK_LABEL[b.perk]];
    case "blast":
      return [`Firecracker ${b.damage}`];
    case "extra":
      return [b.amount !== null ? `${b.label} ${b.amount}` : b.label];
    case "saved":
      return ["Saved on 1"];
    case "mend":
      return b.heals.map((h) => `Heal +${h.amount}`);
    case "poison":
      return b.bites.map((p) => `Poison -${p.damage}`);
    default:
      return [];
  }
}

/** The perk names a player reads on a summary card. */
export const PERK_LABEL: Record<GildedPerk, string> = {
  thorns: "Thorns",
  flow: "Flow",
  echo: "Echo",
  sunder: "Sunder",
  twin: "Twin",
  toll: "Toll",
  surge: "Surge",
};

/**
 * Keep a turn inside `PLAYBACK_CAP_MS`. First gather the end-of-turn consequences onto one
 * summary card; if the turn is still over, shorten every beat (and every blow's offsets) by the
 * same factor, rounding down, so the sum can never pass the cap.
 */
function fitToCap(all: TurnBeat[]): TurnBeat[] {
  const cut = finaleStart(all);
  const finale = all.slice(cut);
  const beats = all.slice(0, cut);
  return [...fitPlay(beats), ...finale];
}

/** The phases that only close a match: no pick follows them, so the cap leaves them whole. */
const FINALE = new Set<TurnPhase>(["down", "bothDown", "verdict"]);

/** Where the finale starts (the beats from there on, settle included), or the length if none. */
export function finaleStart(beats: readonly TurnBeat[]): number {
  const i = beats.findIndex((b) => FINALE.has(b.phase));
  return i < 0 ? beats.length : i;
}

function fitPlay(beats: TurnBeat[]): TurnBeat[] {
  if (totalMs(beats) <= PLAYBACK_CAP_MS) return beats;
  const first = beats.findIndex((b) => GATHERABLE.has(b.phase));
  let out = beats;
  if (first >= 0) {
    const tail = beats.slice(first);
    const lines = tail.filter((b) => GATHERABLE.has(b.phase)).flatMap(summaryLines);
    out = [...beats.slice(0, first), { phase: "summary", ms: TIMELINE_MS.summary, lines }, ...tail.filter((b) => !GATHERABLE.has(b.phase))];
  }
  const total = totalMs(out);
  if (total <= PLAYBACK_CAP_MS) return out;
  const k = PLAYBACK_CAP_MS / total;
  const scale = (n: number) => Math.floor(n * k);
  return out.map((b) =>
    b.phase === "blows"
      ? { ...b, ms: scale(b.ms), blows: b.blows.map((x) => ({ ...x, at: scale(x.at), windup: scale(x.windup), lands: scale(x.lands) })) }
      : { ...b, ms: scale(b.ms) },
  );
}

/** Wall-clock time a list of beats takes. */
export function totalMs(beats: readonly TurnBeat[]): number {
  return beats.reduce((sum, b) => sum + b.ms, 0);
}

/** Where each beat starts, from the start of the turn. */
export function beatStarts(beats: readonly TurnBeat[]): number[] {
  let t = 0;
  return beats.map((b) => {
    const at = t;
    t += b.ms;
    return at;
  });
}

/** How long the client needs to play this turn. The server holds the next pick shut for this long. */
export const playbackMs: PlaybackFn = (outcome) => totalMs(planTurn(outcome));

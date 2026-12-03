// The Director (client/contracts.ts PlanCues): one turn's beats (engine/timeline planTurn) into
// timed cues for the 3D stage and the HUD. PURE and deterministic: no clock, no randomness, so the
// same turn always plays the same way on both phones.
//
// The beats are authoritative for order and length (PLAN 7.3 "staging when both act at once":
// guards and abilities go up first, then the dice, then the blows, then what they caused). The
// Director only decides how each beat LOOKS: which animation, which trail, which number, which
// sound, where the camera sits, and the plain-English caption under the arena.
//
// Health: `hp` cues start at `startHp`, follow every damage and heal as it lands, and the settle
// beat always ends on `outcome.hp` exactly, whatever the running count made of a crowded turn.
//
// The cut scenes (a crit, the knockout, the victory, the intro before turn 1) are cues like any
// other: letterbox bars (`cinema`), a camera shot, a brush title, and slow motion. Every beat's ms
// is wall-clock time, so a cut scene's freezes and slow motion cost real time out of the beat the
// engine gave it (TIMELINE_MS.crit per crit, TIMELINE_MS.finisher for the knockout); see
// CRIT_WALL_MS and FINISHER_WALL_MS. The knockout cut scene replaces the last blow itself (the one
// the engine marks `finisher`): nobody is hit to 0 first and then knocked out again.
//
// The dice are thrown in the wide shot, both at once, each landing beside its thrower, and every
// die carries what its face means (dieRead) for the HUD to say over it. Lasting states (poison, a
// hex, an oath, a war cry, a rally, regen) go out as `status` cues the moment they take hold.
import type { Anim, CameraShot, Cue, CuePlan, DieRead, FighterStatus, FxId, NumberTone, PlanCues, PropClass, Side, SoundId, TitleId } from "./contracts";
import { LOADED_KEEP, LOADED_THROW, loadedKeep, loadedThrow, stageAbility, stageBlast, type SceneKit } from "./abilityScenes";
import { guardSigOf, mendSigOf } from "./cardLook";
import { BOLT_LANDS, BOLT_RELEASE, DRAIN_LANDS_MS, GUARD_LEAD, TWIN_CUT_MS } from "./fx/spec";
import { propClassOf } from "./props";
import { STAGE_REVEAL_MS } from "./hudPlay";
import { resolveKitCard } from "../../shared/engine/kit";
import { getItem } from "../../shared/engine/items";
import { attackDamage, beatStarts, PERK_LABEL, TIMELINE_MS, totalMs as beatsTotalMs, type BlowCue, type Exchange, type ShownPick, type TurnBeat } from "../../shared/engine/timeline";
import { ABILITY_BASE, CHILL_TURNS, HEX_TURNS, OATH_TURNS, POISON_PER_TURN, hasTrait, traitN, type KitCard, type SpecialId } from "../../shared/engine/turns";
import type { Hand, HandCard } from "../../shared/engine/types";

/** Every Director duration, in ms of playback time. One table, like engine/timeline's. */
export const DIRECTOR_MS = {
  /** How long a caption stays up when nothing replaces it. */
  caption: 1_200,
  /**
   * The freeze on a landed blow: the engine's own per-blow stop, so an ordinary hit costs exactly
   * what the beat budgets for it. A crit freezes longer (PLAN 7.3: impact weight), and the
   * knockout blow longest; both extras come out of their cut scene's share (CRIT_WALL_MS, FINISHER_WALL_MS).
   */
  hitStop: TIMELINE_MS.hitStop,
  critStop: 260,
  finisherStop: 300,
  /** Reduced motion keeps the beat but barely stops the clock. */
  hitStopReduced: 40,
  critStopReduced: 60,
  /** A crit's slow motion after the freeze, and the knockout blow's (long enough to watch the fall begin). */
  critSlow: 400,
  koSlow: 500,
  /** The held coil at the end of a crit's wind-up, in slow motion, just before the swing; the knockout holds it longer. */
  windupSlow: 300,
  finisherCoil: 400,
  /** The impact frame: a two-ink negative flash, under the freeze. The knockout's holds a beat longer. */
  impact: 70,
  finisherImpact: 120,
  /** A crit's shots after it lands: the hard cut across the target, then the slow push in. */
  critImpactShot: 350,
  critPush: 800,
  /** The letterbox stays this long after a crit lands (the two shots above). */
  critTail: 1_150,
  /** How long each brush title stays up. */
  critTitle: 1_100,
  koTitle: 1_600,
  verdictTitle: 2_200,
  /** The victory title lands once the winner has struck the pose. */
  verdictTitleAt: 600,
  /** The intro before turn 1: the crane down, the stances, then "Begin" this long before the end. */
  intro: 2_800,
  introCrane: 2_200,
  introBegin: 600,
  introTitle: 800,
  /** A mirror's answer, after the blow it sends back: the engine's own gap, so the beat holds it. */
  answer: TIMELINE_MS.answer,
  /** A twin's second blow, after the first: far enough behind to read as a second cut, not an echo. */
  twin: 350,
  /**
   * Loaded Dice: both dice leave the hand together once they have been weighed in the palm, tumble
   * side by side, and the kept one is marked after both faces have sat still long enough to compare
   * (client/three/abilityScenes.ts; these are the full-length beat's, a capped turn's come sooner).
   */
  loadedThrow: LOADED_THROW,
  loadedKeep: LOADED_KEEP,
  /**
   * The lifesteal ribbon's flight from the one bled to the drinker (its head,
   * fx/spec.ts DRAIN_LANDS_MS): the heal number waits for the life to arrive instead of popping as it leaves.
   */
  drainLands: DRAIN_LANDS_MS,
} as const;

/** Slow-motion clock rates (contracts: 0.2-1). A crit dips; a knockout falls slower still. */
const CRIT_RATE = 0.4;
const KO_RATE = 0.35;
/** The wind-up's coil is held, not frozen: half speed reads as weight without stalling the swing. */
const WINDUP_RATE = 0.5;
/** Reduced motion keeps every title, shorter (the HUD fades it instead of slamming it). */
const REDUCED_TITLE = 0.6;

/**
 * The real time a crit's staging adds on top of an ordinary landed blow: the longer freeze and both
 * slow-motion stretches. It must fit inside TIMELINE_MS.crit (pinned in director.test), or the
 * playback runs late and hurries the rest of the turn.
 */
export const CRIT_WALL_MS =
  DIRECTOR_MS.critStop - DIRECTOR_MS.hitStop +
  DIRECTOR_MS.critSlow * (1 / CRIT_RATE - 1) +
  DIRECTOR_MS.windupSlow * (1 / WINDUP_RATE - 1);

/** The same for the knockout blow, inside TIMELINE_MS.finisher (pinned in director.test). */
export const FINISHER_WALL_MS =
  DIRECTOR_MS.finisherStop - DIRECTOR_MS.hitStop +
  DIRECTOR_MS.koSlow * (1 / KO_RATE - 1) +
  DIRECTOR_MS.finisherCoil * (1 / WINDUP_RATE - 1);

/** The cut-scene shots. Reduced motion never cuts to them: the camera stays on the wide shot. */
const CINE_SHOTS: ReadonlySet<CameraShot> = new Set<CameraShot>(["crit-push", "ko-orbit", "crit-windup", "crit-impact", "finisher", "victory", "intro"]);

/** A blow this big (after guards) reads as a heavy hit, not a light one. */
const HEAVY_HIT = 5;
/** A blow this big that is no crit staggers them (the long reel, held), not just knocks them back. */
const STAGGER_HIT = 8;

/** The lasting state an ability puts on someone, and on whom: the one it was cast at, or the caster. */
const SPECIAL_STATUS: Partial<Record<SpecialId, { status: FighterStatus; on: "foe" | "self" }>> = {
  poison: { status: "poison", on: "foe" },
  hex: { status: "hex", on: "foe" },
  oath: { status: "oath", on: "self" },
  "battle-cry": { status: "battle-cry", on: "self" },
};

const ATTACK_ANIM: Record<PropClass, Anim> = {
  blade: "slash",
  heavy: "heavy",
  polearm: "thrust",
  dagger: "stab",
  bow: "shoot",
  crossbow: "crossbow",
  thrown: "throw",
  whip: "slash",
  "shield-round": "slash",
  "shield-tower": "slash",
  "shield-plank": "slash",
  cup: "slash",
  bowl: "slash",
  bottle: "throw",
  food: "slash",
  charm: "cast",
  scroll: "cast",
  dice: "dice",
};

/** The base cue a blow travels as, from the attacker to the target. Null: no trail of its own. */
const TRAIL: Partial<Record<PropClass, FxId>> = {
  blade: "trail-slash",
  whip: "trail-slash",
  heavy: "trail-heavy",
  polearm: "trail-thrust",
  dagger: "trail-thrust",
  bow: "projectile-arrow",
  crossbow: "projectile-bolt",
  thrown: "projectile-kunai",
};

/** What a blow sounds like when it lands on a body, by what threw it. */
function hitSound(prop: PropClass): SoundId {
  if (prop === "heavy") return "hit-wood";
  if (prop === "whip" || prop === "bow" || prop === "dice") return "hit-cloth";
  return "hit-metal";
}

/** What a blow sounds like when a guard takes it, by what the guard is made of. */
function guardSound(prop: PropClass): SoundId {
  if (prop === "shield-plank" || prop === "shield-round") return prop === "shield-plank" ? "hit-wood" : "hit-metal";
  if (prop === "shield-tower" || prop === "charm") return "hit-metal";
  return "hit-cloth";
}

/**
 * The four moves as a caption says them mid-sentence, in lowercase ("Their attack hits for 2"); card
 * names keep their capitals ("Their Katana crits for 9"). Every caption starts with Your/Their/You/They.
 */
const MOVE_NAME = { strike: "attack", guard: "defend", tend: "heal", gamble: "lucky roll" } as const;
/** The same moves as the reveal says them: "You attack", "They take a lucky roll". */
const MOVE_VERB = { strike: "attack", guard: "defend", tend: "heal", gamble: "take a lucky roll" } as const;

export const planCues: PlanCues = (input) => {
  const { outcome, ids, hands, startHp } = input;
  // Presentation only: the reveal of two played cards holds for STAGE_REVEAL_MS, not the engine's
  // shorter beat, and every later beat starts that much later (beatStarts sums the stretched ms).
  const beats = input.beats.map((b) => (b.phase === "reveal" && b.picks.length > 0 ? { ...b, ms: Math.max(b.ms, STAGE_REVEAL_MS) } : b));
  const reduced = input.reducedMotion === true;
  const total = beatsTotalMs(beats);
  const starts = beatStarts(beats);
  const cues: Cue[] = [];

  const sideOf = (id: string): Side => (id === ids.near ? "near" : "far");
  const other = (s: Side): Side => (s === "near" ? "far" : "near");
  // Captions speak to the viewer: "Your Katana crits for 9", "Their Iron Shield blocks it".
  const owner = (s: Side) => (s === "near" ? "Your" : "Their");
  const subject = (s: Side) => (s === "near" ? "You" : "They");
  const object = (s: Side) => (s === "near" ? "you" : "them");

  const hp: Record<Side, number> = { near: startHp.near, far: startHp.far };
  // A fighter the Lucky Charm saves later this turn reads 1, not 0, until the save plays: its scene comes
  // beats after the blow, and an empty bar held about 2 s read as a knockout.
  const charmed = new Set(beats.flatMap((b) => (b.phase === "saved" ? [sideOf(b.by)] : [])));

  // Every cue goes through here: rounded, kept inside its own beat and inside the turn.
  let beatStart = 0;
  let beatEnd = 0;
  const put = (offset: number, cue: Omit<Cue, "at"> & Record<string, unknown>) => {
    const at = Math.round(Math.min(beatStart + Math.max(0, offset), Math.max(beatStart, beatEnd - 1), total));
    cues.push({ ...cue, at } as Cue);
  };
  const setHp = (offset: number, side: Side, value: number) => {
    hp[side] = Math.max(charmed.has(side) ? 1 : 0, value);
    put(offset, { kind: "hp", side, hp: hp[side] });
  };
  const damage = (offset: number, side: Side, amount: number, tone: NumberTone) => {
    if (amount <= 0) return;
    put(offset, { kind: "number", side, value: amount, tone });
    setHp(offset, side, hp[side] - amount);
  };
  const heal = (offset: number, side: Side, amount: number) => {
    if (amount <= 0) return;
    put(offset, { kind: "number", side, value: amount, tone: "heal" });
    setHp(offset, side, hp[side] + amount);
  };
  const caption = (offset: number, text: string, ms: number = DIRECTOR_MS.caption) => put(offset, { kind: "caption", text, ms });
  // Reduced motion never cuts to a cut scene shot: the wide one, or the `calm` shot a scene names.
  const camera = (offset: number, shot: CameraShot, ms: number, calm: CameraShot = "wide") => {
    if (ms <= 0) return;
    put(offset, { kind: "camera", shot: reduced && CINE_SHOTS.has(shot) ? calm : shot, ms });
  };
  const title = (offset: number, id: TitleId, ms: number, side?: Side) =>
    put(offset, { kind: "title", title: id, ...(side ? { side } : {}), ms: reduced ? Math.round(ms * REDUCED_TITLE) : ms });
  // Letterbox bars and the impact flash are motion: reduced motion has neither.
  const cinema = (offset: number, ms: number) => {
    if (!reduced) put(offset, { kind: "cinema", ms });
  };
  const slowmo = (offset: number, ms: number, rate: number) => {
    if (!reduced && ms > 0) put(offset, { kind: "slowmo", ms, rate });
  };
  const hitstop = (offset: number, weight: "hit" | "crit" | "finish") =>
    put(offset, {
      kind: "hitstop",
      ms: reduced
        ? weight === "hit" ? DIRECTOR_MS.hitStopReduced : DIRECTOR_MS.critStopReduced
        : weight === "finish" ? DIRECTOR_MS.finisherStop : weight === "crit" ? DIRECTOR_MS.critStop : DIRECTOR_MS.hitStop,
    });
  const scene: SceneKit = {
    reduced,
    put: (offset, cue) => put(offset, cue),
    camera,
    hitstop: (offset, weight) => hitstop(offset, weight),
    slowmo,
  };
  // A lasting state taking hold (or lifting), once per side and state a turn: the stage wraps the
  // body in it and the HUD shows its chip. Taking hold rings, unless the state was already there.
  const statusSeen = new Set<string>();
  const status = (offset: number, side: Side, st: FighterStatus, on: boolean, quiet = false) => {
    const key = `${side} ${st} ${on}`;
    if (statusSeen.has(key)) return;
    statusSeen.add(key);
    put(offset, { kind: "status", side, status: st, on });
    if (on && !quiet) put(offset, { kind: "sound", sound: "status" });
  };
  /** Still standing once the turn is done (the engine only puts a state on someone left standing). */
  const standing = (s: Side) => (outcome.hp[ids[s]] ?? 1) > 0;

  // The knockout blow is the cut scene: whoever is knocked out falls on it.
  const verdict = beats.find((b): b is Extract<TurnBeat, { phase: "verdict" }> => b.phase === "verdict")?.verdict;
  const finishedDown = beats.find((b): b is Extract<TurnBeat, { phase: "down" }> => b.phase === "down");
  const koSide: Side | null = verdict?.kind === "ko" ? sideOf(verdict.loserId) : finishedDown ? sideOf(finishedDown.who) : null;
  // A drain heals in the mend beat after the blows, ribbon and all: the blow itself only bleeds.
  const drainedLater = (s: Side) =>
    beats.some((b) => b.phase === "mend" && b.heals.some((h) => h.drained && sideOf(h.by) === s));
  /** Who is already lying down, felled by the knockout blow: no heal plays on them after it. */
  const felled: Record<Side, boolean> = { near: false, far: false };

  // ---- what each fighter played ---------------------------------------------------------------
  const reveal = beats.find((b): b is Extract<TurnBeat, { phase: "reveal" }> => b.phase === "reveal");
  const pickOf = (s: Side): ShownPick | undefined => reveal?.picks.find((p) => sideOf(p.by) === s);
  const handCard = (s: Side, slot: number | undefined): HandCard | null =>
    slot === undefined ? null : ((hands[s] as Hand)[slot] ?? null);
  const pickedCard = (s: Side): HandCard | null => {
    const p = pickOf(s);
    return p?.action === "card" ? handCard(s, p.slot) : null;
  };
  const pickProp = (s: Side): PropClass => {
    const p = pickOf(s);
    if (!p) return propClassOf("guard");
    if (p.action === "card") return propClassOf(pickedCard(s)?.id ?? "guard");
    return propClassOf(p.action);
  };
  /** The card (or always-there move) whose model the fighter holds: its prop family's look. */
  const pickCard = (s: Side): string => {
    const p = pickOf(s);
    if (!p) return "guard";
    if (p.action === "card") return pickedCard(s)?.id ?? "guard";
    return p.action;
  };
  const pickName = (s: Side): string => {
    const p = pickOf(s);
    if (!p) return MOVE_NAME.guard;
    if (p.action === "card") return nameOf(pickedCard(s)?.id) ?? "a card";
    return MOVE_NAME[p.action];
  };
  const kitOf = (card: HandCard | null): KitCard | null => {
    if (!card) return null;
    try {
      return resolveKitCard(card);
    } catch {
      return null;
    }
  };
  /** The hand card a swing came from (a Whetstone or Focus Herb can swing a card nobody picked). */
  const weaponCard = (s: Side, weapon: string): HandCard | null => (hands[s] as Hand).find((c) => c?.id === weapon) ?? null;
  const abilityName = (s: Side, effect: SpecialId): string => {
    if (effect === "gamble") return MOVE_NAME.gamble;
    const card = (hands[s] as Hand).find((c) => c && getItem(c.id)?.special === effect);
    return nameOf(card?.id) ?? "an ability";
  };
  /** The magnitude an ability plays at: its card's value (a level raises it), Level 1's without one. */
  const abilityValue = (s: Side, effect: SpecialId): number => {
    const card = (hands[s] as Hand).find((c) => c && getItem(c.id)?.special === effect) ?? null;
    return kitOf(card)?.value ?? ABILITY_BASE[effect];
  };
  /** One side's move, as the reveal says it: "You play Katana", "They defend". */
  const pickLine = (s: Side): string => {
    const p = pickOf(s);
    if (p?.action === "card") return `${subject(s)} play ${pickName(s)}`;
    return `${subject(s)} ${MOVE_VERB[p?.action ?? "guard"]}`;
  };
  /**
   * What an ability does, from the viewer's side, at magnitude `n`: "their hits land 3 less for 2
   * turns" when you cast a Hex Doll, "your hits land 3 less" when they do. Null for a passive (it
   * never plays) and the Firecracker (its burst says it).
   */
  const abilityDoes = (effect: SpecialId, n: number, s: Side): string | null => {
    const t = other(s);
    const turns = (k: number) => (k === 1 ? "1 turn" : `${k} turns`);
    switch (effect) {
      case "hex":
        return `${owner(t).toLowerCase()} hits land ${n} less for ${turns(HEX_TURNS)}`;
      case "oath":
        return `hits on ${object(s)} land ${n} less for ${turns(OATH_TURNS)}`;
      case "poison":
        return `${subject(t).toLowerCase()} lose ${POISON_PER_TURN} a turn for ${turns(n)}`;
      case "battle-cry":
        return `${subject(s).toLowerCase()} hit for ${n} more, all fight`;
      case "smoke":
        return n > 0 ? `attacks on ${object(s)} miss this turn, and ${owner(s).toLowerCase()} cards ready ${n} sooner` : `attacks on ${object(s)} miss this turn`;
      case "mirror":
        return n > 0 ? `hits on ${object(s)} this turn go back, ${n} harder` : `hits on ${object(s)} this turn go back`;
      case "second-wind":
        return `all ${owner(s).toLowerCase()} cards are ready, and ${subject(s).toLowerCase()} heal ${n}`;
      case "focus":
        return n > 0 ? `${owner(s).toLowerCase()} longest-waiting card plays now, for ${n} more` : `${owner(s).toLowerCase()} longest-waiting card plays now`;
      case "whetstone":
        return `${owner(s).toLowerCase()} best weapon swings for ${n} more, then waits`;
      case "frost":
        return `an attack now, then ${owner(t).toLowerCase()} bought cards freeze for ${n === 1 ? `${owner(t).toLowerCase()} next turn` : `${n} turns`}`;
      case "loaded-die":
        return n > 0 ? `a lucky roll, rolled twice, keep the better, ${n} more on a hit` : "a lucky roll, rolled twice, keep the better";
      case "gamble":
        return `a high roll hits ${object(t)}, a low one hits ${object(s)}`;
      case "firecracker":
      case "iron-will":
      case "ox":
        return null;
    }
  };
  const hexedThisTurn = (target: Side) =>
    beats.some((b) => b.phase === "special" && b.effect === "hex" && sideOf(b.by) === other(target));

  put(0, { kind: "hp", side: "near", hp: hp.near });
  put(0, { kind: "hp", side: "far", hp: hp.far });

  beats.forEach((b, i) => {
    beatStart = starts[i];
    beatEnd = starts[i] + b.ms;
    switch (b.phase) {
      case "slate":
        camera(0, "wide", b.ms);
        put(0, { kind: "anim", side: "near", anim: "ready" });
        put(0, { kind: "anim", side: "far", anim: "ready" });
        break;

      case "reveal":
        camera(0, "over-near", b.ms);
        put(0, { kind: "sound", sound: "reveal" });
        for (const p of b.picks) {
          const s = sideOf(p.by);
          put(0, { kind: "reveal", side: s, action: p.slot !== undefined ? { kind: p.action, slot: p.slot } : { kind: p.action } });
        }
        // Both moves in words while the cards are read: yours first ("You play Katana · They defend").
        if (b.picks.length > 0) {
          const said = (["near", "far"] as const).filter((s) => pickOf(s)).map((s) => pickLine(s));
          caption(0, said.join(" · "), b.ms);
        }
        break;

      case "hold":
        for (const h of b.holds) {
          const s = sideOf(h.by);
          const prop = pickProp(s);
          const anim: Anim = h.pose === "mend" ? "ready" : prop === "shield-tower" || prop === "shield-plank" ? "brace" : "guard";
          put(0, { kind: "anim", side: s, anim, prop, card: pickCard(s) });
        }
        break;

      case "special": {
        // A cut scene (abilityScenes.ts): the cast, the effect crossing, and its landing, where it
        // is said in words at the card's own number and any lasting state takes hold.
        const s = sideOf(b.by);
        const t = other(s);
        const name = abilityName(s, b.effect);
        cinema(0, b.ms);
        const lands = stageAbility(scene, { effect: b.effect, s, t, prop: pickProp(s), card: pickCard(s), blast: b.blast, ms: b.ms });
        if (b.surge !== null) put(lands, { kind: "fx", fx: "gilded:surge", from: s, intensity: 2 });
        const lasting = SPECIAL_STATUS[b.effect];
        if (lasting) status(lands, lasting.on === "self" ? s : t, lasting.status, true);
        if (b.loaded) {
          const { rolls, kept } = b.loaded;
          // Back out to the wide shot for the throw: both dice leave the hand together and land side
          // by side beside the thrower, then the one kept is marked and the other set aside. The one
          // "dice" sound carries both landings (audio drops a "dice-land" this close to a throw's).
          const at = loadedThrow(b.ms);
          const keep = loadedKeep(b.ms);
          camera(at, "wide", b.ms - at);
          put(at, { kind: "sound", sound: "dice" });
          put(at, { kind: "dice", side: s, face: rolls[0] });
          put(at, { kind: "dice", side: s, face: rolls[1] });
          put(keep, { kind: "dice", side: s, face: rolls[0], kept: kept === 0 });
          put(keep, { kind: "dice", side: s, face: rolls[1], kept: kept === 1 });
          const does = abilityDoes(b.effect, abilityValue(s, b.effect), s);
          caption(0, does ? `${subject(s)} play ${name}: ${does}` : `${subject(s)} play ${name}`, keep);
          caption(keep, `${subject(s)} roll twice and keep the ${rolls[kept]}`, b.ms - keep);
          break;
        }
        // The name while it is cast; what it does once it lands (a Firecracker's, its damage).
        caption(0, `${subject(s)} play ${name}`, lands);
        if (b.blast > 0) {
          // The burst and the foe's reaction are the scene's; the number is said here.
          damage(lands, t, b.blast, "damage");
          caption(lands, `${subject(s)} play ${name}: it hits ${object(t)} for ${b.blast}, and no guard stops it`, b.ms - lands);
        } else {
          const does = abilityDoes(b.effect, abilityValue(s, b.effect), s);
          caption(lands, does ? `${subject(s)} play ${name}: ${does}` : `${subject(s)} play ${name}`, b.ms - lands);
        }
        break;
      }

      case "smothered": {
        const s = sideOf(b.by);
        const t = sideOf(b.target);
        put(0, { kind: "fx", fx: "smothered", from: s, to: t, intensity: 2 });
        caption(0, s === "near" ? "Your smoke hides you" : "Their smoke hides them", b.ms);
        break;
      }

      case "dice": {
        // Both fighters throw at once, in the wide shot, each die landing beside its thrower; the HUD
        // reads each face out over it (what it means: a Critical, a Backfire) once it lands.
        camera(0, "wide", b.ms);
        // The throw's sound plays its own landing as the tumble ends, so no "dice-land" rides on it.
        put(0, { kind: "sound", sound: "dice" });
        for (const x of b.rolls) {
          const s = sideOf(x.attacker);
          const atk = x.attack;
          if (atk.kind !== "swing" && atk.kind !== "luck") continue;
          if (atk.kind === "luck") put(0, { kind: "anim", side: s, anim: "dice", prop: "dice", card: "gamble" });
          // The cue is the throw; the die lands face up when the planner's tumble ends. Loaded Dice
          // threw theirs in the ability's beat: this marks the kept one again and reads it out.
          put(0, { kind: "dice", side: s, face: atk.roll, ...(atk.kind === "luck" && atk.rolls ? { kept: true } : {}), read: dieRead(atk) });
        }
        break;
      }

      case "blows": {
        camera(0, "wide", b.ms);
        // Each blow stops the clock when it lands, so later offsets inside the beat shift by the
        // stops already taken: the beat budget (engine) includes them as wall-clock time.
        // A crossbow lands late (its held aim), and the blows behind it move back by as much, so
        // every hit keeps the engine's stagger to the next swing. It comes out of the beat's read time.
        let late = 0;
        for (const x of b.blows) {
          blow(x, late);
          late += boltHold(x);
        }
        break;
      }

      case "perk": {
        const s = sideOf(b.by);
        const t = b.target !== null ? sideOf(b.target) : undefined;
        put(0, { kind: "fx", fx: `gilded:${b.perk}`, from: s, ...(t ? { to: t } : {}), intensity: 2 });
        if (b.perk === "thorns" && t && b.amount) {
          put(150, { kind: "anim", side: t, anim: "hit-light" });
          put(150, { kind: "sound", sound: "hit-metal" });
          damage(150, t, b.amount, "damage");
          caption(0, `${owner(s)} Thorns hit ${object(t)} for ${b.amount}`, b.ms);
        } else {
          caption(0, perkCaption(owner(s), b.perk, b.amount), b.ms);
        }
        break;
      }

      case "blast": {
        const s = sideOf(b.by);
        const t = other(s);
        const lands = stageBlast(scene, s, t, b.ms);
        damage(lands, t, b.damage, "damage");
        caption(lands, `${owner(s)} Firecracker hits ${object(t)} for ${b.damage}`, b.ms - lands);
        break;
      }

      case "saved": {
        const s = sideOf(b.by);
        charmed.delete(s);
        const charm = (hands[s] as Hand).find((c) => c && getItem(c.id)?.special === "iron-will") ?? null;
        // The charm's own scene: the light drawn in, then its shatter as the health is held.
        cinema(0, b.ms);
        const lands = stageAbility(scene, { effect: "iron-will", s, t: other(s), prop: "charm", card: charm?.id ?? "luckycharm", ms: b.ms });
        setHp(lands, s, Math.max(1, kitOf(charm)?.value ?? 1));
        caption(lands, `${owner(s)} Lucky Charm leaves ${object(s)} on ${hp[s]}`, b.ms - lands);
        break;
      }

      case "mend": {
        const lines: string[] = [];
        let drank = false;
        for (const h of b.heals) {
          const s = sideOf(h.by);
          // The knockout blow already laid them down: the heal the engine counted first plays no more.
          if (felled[s]) continue;
          if (h.drained) {
            // The life drawn out of the one bled flies back to the drinker (`from`, as every cue names its
            // actor) as a ribbon, and the heal lands when it arrives.
            put(0, { kind: "fx", fx: "lifesteal", from: s, to: other(s), intensity: h.amount >= 3 ? 2 : 1 });
            put(0, { kind: "sound", sound: "lifesteal" });
            heal(DIRECTOR_MS.drainLands, s, h.amount);
            lines.push(`${subject(s)} drain ${h.amount}`);
            continue;
          }
          const prop = pickProp(s);
          const anim: Anim | null = prop === "food" ? "eat" : prop === "cup" || prop === "bowl" || prop === "bottle" ? "drink" : null;
          if (anim) put(0, { kind: "anim", side: s, anim, prop, card: pickCard(s) });
          drank ||= anim === "drink";
          put(0, { kind: "fx", fx: "heal", from: s, intensity: h.amount >= 5 ? 2 : 1 });
          // The mend heals its own way too (cardLook.ts MEND_SIG): tea steams, a bottle lets go blossoms.
          const sig = mendSigOf(pickCard(s));
          if (sig) put(0, { kind: "fx", fx: `mend:${sig}`, from: s, intensity: h.amount >= 5 ? 2 : 1 });
          const card = kitOf(pickedCard(s));
          if (card && hasTrait(card, "cleanse")) {
            put(100, { kind: "fx", fx: "cleanse", from: s, intensity: 1 });
            status(100, s, "poison", false);
          }
          if (card && hasTrait(card, "regen")) {
            put(100, { kind: "fx", fx: "regen", from: s, intensity: 1 });
            if (standing(s)) status(100, s, "regen", true);
          }
          heal(250, s, h.amount);
          lines.push(`${subject(s)} heal ${h.amount}`);
        }
        if (b.heals.some((h) => !h.drained && !felled[sideOf(h.by)])) put(0, { kind: "sound", sound: drank ? "drink" : "heal" });
        if (lines.length > 0) caption(0, lines.join(" · "), b.ms);
        break;
      }

      case "poison": {
        put(0, { kind: "sound", sound: "poison" });
        for (const p of b.bites) {
          const s = sideOf(p.on);
          // It was already on them: the aura holds (a turn joined mid-way picks it up here too).
          status(0, s, "poison", true, true);
          put(0, { kind: "fx", fx: "poison-tick", from: s, intensity: 1 });
          damage(150, s, p.damage, "poison");
        }
        caption(0, b.bites.map((p) => `Poison: ${object(sideOf(p.on)) === "you" ? "you lose" : "they lose"} ${p.damage}`).join(" · "), b.ms);
        break;
      }

      case "extra": {
        const s = b.who !== null ? sideOf(b.who) : "near";
        caption(0, b.amount !== null ? `${b.label} ${b.amount}` : b.label, b.ms);
        if (b.who !== null) put(0, { kind: "fx", fx: "hit", from: s, intensity: 1 });
        break;
      }

      case "summary": {
        // A crowded turn's consequences, gathered on one card: the bars jump to where they end
        // (zero for both if they are about to get back up in overtime).
        caption(0, b.lines.join(" · "), b.ms);
        const overtime = beats.some((x) => x.phase === "overtime");
        for (const s of ["near", "far"] as const) {
          const end = overtime ? 0 : (outcome.hp[ids[s]] ?? hp[s]);
          if (end !== hp[s]) setHp(200, s, end);
        }
        break;
      }

      case "overtime": {
        put(0, { kind: "anim", side: "near", anim: "ko" });
        put(0, { kind: "anim", side: "far", anim: "ko" });
        setHp(0, "near", 0);
        setHp(0, "far", 0);
        put(0, { kind: "sound", sound: "gong" });
        put(300, { kind: "fx", fx: "overtime-lantern", from: "near", intensity: 3 });
        put(300, { kind: "fx", fx: "overtime-lantern", from: "far", intensity: 3 });
        caption(0, "Both fell. Both get back up on half health", b.ms);
        put(Math.round(b.ms * 0.45), { kind: "anim", side: "near", anim: "getup" });
        put(Math.round(b.ms * 0.45), { kind: "anim", side: "far", anim: "getup" });
        for (const s of ["near", "far"] as const) setHp(Math.round(b.ms * 0.6), s, outcome.hp[ids[s]] ?? hp[s]);
        break;
      }

      case "down":
      case "bothDown": {
        if (b.phase === "down" && b.finished) {
          // The knockout blow already played the fall (blow(), the finisher): never add or re-run
          // a second knockout cut scene or re-pan the camera.
          const s = sideOf(b.who);
          caption(0, s === "near" ? "You are knocked out" : "They are knocked out", b.ms);
          break;
        }
        // A fall nothing in the blows beat caused (a Firecracker, poison, a mirrored blow, both at
        // once): the whole burst here, the fall in slow motion, the camera low and circling the one
        // who falls. Their ko anim goes first, so the stage knows who that is (focus.ko) before the cut.
        const fallen = b.phase === "down" ? [sideOf(b.who)] : b.by.map(sideOf);
        cinema(0, b.ms);
        for (const s of fallen) {
          put(0, { kind: "anim", side: s, anim: "ko" });
          put(0, { kind: "fx", fx: "finisher", from: other(s), to: s, intensity: 3 });
          put(150, { kind: "fx", fx: "ko-ink", from: s, intensity: 3 });
          setHp(0, s, 0);
        }
        camera(0, "finisher", b.ms);
        slowmo(0, DIRECTOR_MS.koSlow, KO_RATE);
        put(0, { kind: "sound", sound: "finish" });
        put(150, { kind: "sound", sound: "ko" });
        title(200, "ko", DIRECTOR_MS.koTitle, fallen.length === 1 ? fallen[0] : undefined);
        caption(0, fallen.length === 2 ? "Both fall" : fallen[0] === "near" ? "You are knocked out" : "They are knocked out", b.ms);
        break;
      }

      case "verdict": {
        // The victory cut scene, from the viewer's side: their win is a victory (flawless from full
        // health), their loss a defeat. Every verdict gets it, a time or coin-flip one too. The
        // winner cue goes first, so the hero shot frames them (focus.winner).
        const v = b.verdict;
        const winner = sideOf(v.winnerId);
        const full = input.maxHp?.[winner];
        const flawless = full !== undefined && outcome.hp[v.winnerId] === full;
        put(0, { kind: "winner", side: winner });
        cinema(0, b.ms);
        camera(0, "victory", b.ms);
        put(200, { kind: "anim", side: winner, anim: "victory" });
        put(200, { kind: "anim", side: other(winner), anim: "defeat" });
        put(400, { kind: "fx", fx: "victory-petals", from: winner, intensity: 3 });
        title(DIRECTOR_MS.verdictTitleAt, winner === "near" ? (flawless ? "flawless" : "victory") : "defeat", DIRECTOR_MS.verdictTitle, winner);
        put(DIRECTOR_MS.verdictTitleAt, { kind: "sound", sound: winner === "near" ? "victory-sting" : "defeat-sting" });
        caption(0, `${v.title}. ${v.reason}`, b.ms);
        break;
      }

      case "settle":
        for (const s of ["near", "far"] as const) {
          hp[s] = Math.max(0, outcome.hp[ids[s]] ?? hp[s]);
          put(0, { kind: "hp", side: s, hp: hp[s] });
        }
        break;
    }
  });

  /**
   * How much later than the engine's impact a crossbow bolt lands (fx/spec.ts BOLT_LANDS), scaled
   * like the blow when the planner squeezes a long turn under its playback cap.
   */
  function boltHold(x: BlowCue): number {
    if (x.attack.kind !== "swing" || propClassOf(x.attack.weapon) !== "crossbow") return 0;
    return Math.round(((BOLT_LANDS - TIMELINE_MS.impact) * impactOf(x)) / TIMELINE_MS.impact);
  }

  /**
   * Where the knockout's rush starts so it peaks as the blow lands: the rush lasts one wind-up of
   * real time (audio RUSH_S), so walk back that long from the landing `l` through the swing (full
   * speed) and the held coil before it (WINDUP_RATE, `held` long; none under reduced motion). Never
   * before the wind-up starts at `w`: a squeezed turn's wind-up is shorter than the rush.
   */
  function rushAt(w: number, s: number, l: number, held: number): number {
    const left = TIMELINE_MS.windup - (l - s);
    if (left <= 0) return l - TIMELINE_MS.windup;
    const slow = reduced ? 0 : held;
    const back = left <= slow / WINDUP_RATE ? left * WINDUP_RATE : slow + left - slow / WINDUP_RATE;
    return Math.max(w, s - Math.round(back));
  }

  /** From the swing to the landing, as the planner scaled it (a crit's wind-up comes before the swing). */
  function impactOf(x: BlowCue): number {
    return x.lands - x.at - x.windup;
  }

  /**
   * One blow: the swing, its trail, what it met, the number, the hit reaction, and its answer.
   * `late` is how far the crossbows before it in the beat have pushed it back.
   *
   * The knockout blow (`finisher`) IS the knockout cut scene, in place of the ordinary blow: the
   * long coil, the hit that drops them where they stand (the ko anim, not a hit), the low shot on
   * the fall, and the brush title. The down beat after it only lets the fall settle.
   */
  function blow(x: BlowCue, late: number) {
    const a = sideOf(x.attacker);
    const d = other(a);
    const atk = x.attack;
    const card = atk.kind === "swing" ? weaponCard(a, atk.weapon) : null;
    const kit = kitOf(card);
    const prop: PropClass = atk.kind === "swing" ? propClassOf(atk.weapon) : atk.kind === "strike" ? propClassOf("strike") : "dice";
    const what = atk.kind === "swing" ? (nameOf(atk.weapon) ?? "weapon") : atk.kind === "strike" ? MOVE_NAME.strike : MOVE_NAME.gamble;
    // Who this blow knocks out (a Lucky Roll backfire knocks out its own thrower), or null.
    const fin = x.finisher && koSide !== null ? koSide : null;
    const weight = fin ? "finish" : x.crit ? "crit" : "hit";
    // A crit (and the knockout) winds up from `w` and swings at `s`; any other blow swings at once.
    const w = x.at + late;
    const s = w + x.windup;
    const l = x.lands + late + boltHold(x);
    // The bolt and its twang leave on the trigger, at the end of the held aim.
    const release = prop === "crossbow" ? s + Math.round((BOLT_RELEASE * impactOf(x)) / TIMELINE_MS.impact) : s;

    // The wind-up: the bars close, the camera cuts low and tight on the attacker (the aura goes
    // first, so the stage knows who that is: focus.caster), they coil with power gathering, and the
    // coil is held in slow motion just before the swing. The knockout's bars stay closed to the end.
    // A turn squeezed under the cap scaled the wind-up down: the slow motion shrinks with it, so
    // its cost still fits the cut scene's (scaled) share of the beat.
    const squeeze = x.crit || fin ? Math.min(1, x.windup / TIMELINE_MS.windup) : 1;
    if ((x.crit || fin) && x.windup > 0) {
      cinema(w, fin ? beatEnd - beatStart - w : l - w + DIRECTOR_MS.critTail);
      put(w, { kind: "fx", fx: "windup-aura", from: a, to: d, intensity: 3 });
      camera(w, "crit-windup", l - w);
      put(w, { kind: "anim", side: a, anim: "windup", prop, card: atk.kind === "swing" ? atk.weapon : atk.kind === "strike" ? "strike" : "gamble" });
      put(w, { kind: "sound", sound: "whoosh" });
      const held = Math.round((fin ? DIRECTOR_MS.finisherCoil : DIRECTOR_MS.windupSlow) * squeeze);
      if (fin) put(rushAt(w, s, l, held), { kind: "sound", sound: "finisher-rush" });
      slowmo(s - held, held, WINDUP_RATE);
    }

    // A sword crit (or knockout) is the two-handed overhead cut, not the everyday slash.
    const swing: Anim = atk.kind === "luck" ? "dice" : (x.crit || fin) && prop === "blade" ? "heavy" : ATTACK_ANIM[prop];
    put(s, { kind: "anim", side: a, anim: swing, prop, card: atk.kind === "swing" ? atk.weapon : atk.kind === "strike" ? "strike" : "gamble" });
    put(release, { kind: "sound", sound: "swing" });
    // Swinging spends a waiting rally (engine/turns: spent the moment you swing with it).
    if (atk.kind !== "luck") status(s, a, "rally", false);
    const trail = TRAIL[prop];
    if (trail) put(release, { kind: "fx", fx: trail, from: a, to: d, intensity: x.crit || fin ? 3 : 2 });
    if (card?.gilded) put(s, { kind: "fx", fx: "gilded-trail", from: a, to: d, intensity: 2 });
    if (hexedThisTurn(a) && attackDamage(atk) >= 0 && atk.kind !== "luck") put(s, { kind: "fx", fx: "hexed", from: d, to: a, intensity: 1 });

    /** The body's answer to the hit: the one this blow knocks out drops instead of reeling. */
    const react = (side: Side, anim: Anim, extra: { prop?: PropClass; card?: string } = {}) => {
      if (side === fin) {
        put(l, { kind: "anim", side, anim: "ko" });
        felled[side] = true;
      } else {
        put(l, { kind: "anim", side, anim, ...extra });
      }
    };

    land();
    if (fin) knockout(fin);

    function land() {
      // The Lucky Roll: it lands on them, comes back on the roller, or does nothing.
      if (atk.kind === "luck") {
        if (x.smothered) {
          caption(l, `${owner(a)} ${what} hits only smoke`);
          return;
        }
        if (atk.self > 0) {
          put(l, { kind: "fx", fx: "special:gamble", from: a, intensity: 2 });
          put(l, { kind: "fx", fx: "hit", from: a, intensity: atk.self >= 8 ? 3 : 2 });
          react(a, atk.self >= HEAVY_HIT ? "hit-heavy" : "hit-light");
          put(l, { kind: "sound", sound: "hit-cloth" });
          hitstop(l, weight);
          damage(l, a, atk.self, "damage");
          caption(l, `${owner(a)} ${what} backfires: ${subject(a).toLowerCase()} take ${atk.self}`);
          return;
        }
        if (x.reflect) {
          mirrored(x, a, d, l, what);
          return;
        }
        if (atk.add > 0) {
          put(l, { kind: "fx", fx: "special:gamble", from: a, to: d, intensity: 2 });
          put(l, { kind: "fx", fx: "hit", from: d, intensity: atk.add >= 8 ? 3 : 2 });
          react(d, atk.add >= HEAVY_HIT ? "hit-heavy" : "hit-light");
          put(l, { kind: "sound", sound: "hit-cloth" });
          hitstop(l, weight);
          damage(l, d, atk.add, "damage");
          caption(l, `${owner(a)} ${what} hits ${object(d)} for ${atk.add}`);
        } else {
          caption(l, `${owner(a)} ${what} does nothing`);
        }
        return;
      }

      if (x.smothered) {
        caption(l, `${owner(a)} ${what} hits only smoke`);
        return;
      }
      if (x.reflect) {
        mirrored(x, a, d, l, what);
        return;
      }

      const raw = attackDamage(atk);
      const glance = atk.kind === "swing" && atk.outcome === "glance";
      // A Gilded twin's second blow: what it carries, and what gets past the guard.
      const twin = x.perks.find((p) => p.perk === "twin");
      const twinAmount = twin?.amount ?? 0;
      const twinThrough =
        x.defence?.kind === "guarded" ? 0 : x.defence?.kind === "soaked" ? Math.max(0, twinAmount - x.defence.guard) : twinAmount;
      const guardProp = pickProp(d);
      const defPick = pickedCard(d);
      const defKit = kitOf(defPick);
      const sunder = x.perks.some((p) => p.perk === "sunder");
      // The shield meets the blow its own way (cardLook.ts GUARD_SIG): cued GUARD_LEAD early, so a ward is
      // already up when the blow lands. Like block-full it runs from the attacker to the guard.
      if (x.defence) put(l - GUARD_LEAD, { kind: "fx", fx: `guard:${guardSigOf(pickCard(d))}`, from: a, to: d, intensity: raw >= HEAVY_HIT ? 2 : 1 });
      if (sunder) put(l, { kind: "fx", fx: "gilded:sunder", from: a, to: d, intensity: 3 });
      if (x.defence && kit && hasTrait(kit, "pierce")) put(l, { kind: "fx", fx: "pierce", from: a, to: d, intensity: 2 });
      if (x.defence && defKit && hasTrait(defKit, "ward")) put(l, { kind: "fx", fx: "ward", from: d, intensity: 1 });
      if (x.defence && defKit && hasTrait(defKit, "rally")) {
        // A rally fires only when the guard took something off the blow (engine/turns v20.4).
        const held = x.defence.kind === "guarded" ? x.defence.stopped : x.defence.guard;
        if (held > 0) {
          put(l, { kind: "fx", fx: "rally", from: d, intensity: 1 });
          if (standing(d)) status(l + 150, d, "rally", true);
        }
      }

      if (x.defence?.kind === "guarded") {
        put(l, { kind: "fx", fx: "block-full", from: a, to: d, intensity: raw >= HEAVY_HIT ? 2 : 1 });
        put(l, { kind: "anim", side: d, anim: guardProp === "shield-tower" || guardProp === "shield-plank" ? "brace" : "guard", prop: guardProp, card: pickCard(d) });
        put(l, { kind: "sound", sound: "block" });
        put(l, { kind: "sound", sound: guardSound(guardProp) });
        put(l, { kind: "number", side: d, value: x.defence.stopped, tone: "block" });
        hitstop(l, weight);
        // A plural card (Iron Gauntlets) takes the plural verb; no singular card name ends in a lone s.
        const guardName = pickName(d);
        caption(l, `${owner(d)} ${guardName} ${/[^s]s$/.test(guardName) ? "block" : "blocks"} ${owner(a).toLowerCase()} ${what}`);
      } else {
        const through = x.defence?.kind === "soaked" ? x.defence.through : raw;
        if (through <= 0) {
          put(l, { kind: "fx", fx: "glance", from: a, to: d, intensity: 1 });
          caption(l, `${owner(a)} ${what} does nothing`);
        } else {
          const outcomeFx: FxId = x.crit ? "crit" : glance ? "glance" : "hit";
          if (x.defence) put(l, { kind: "fx", fx: "block-partial", from: a, to: d, intensity: 1 });
          put(l, { kind: "fx", fx: outcomeFx, from: a, to: d, intensity: x.crit ? 3 : through >= HEAVY_HIT ? 2 : 1 });
          // A heavy hit throws sparks off the target, so ordinary blows have weight too (a crit's are bigger, below).
          if (!x.crit && !fin && through >= HEAVY_HIT) put(l, { kind: "fx", fx: "impact-sparks", from: a, to: d, intensity: through >= STAGGER_HIT ? 2 : 1 });
          if (x.crit && !fin) title(l, "crit", DIRECTOR_MS.critTitle, a);
          // Through a guard (a partial block, or a Pierce that cracked it) the shield is knocked
          // aside; a crit in the open lifts them off their feet; a big plain hit staggers them.
          if (x.defence) react(d, "guard-break", { prop: guardProp, card: pickCard(d) });
          else react(d, x.crit ? "hit-crit" : through >= STAGGER_HIT ? "stagger" : through >= HEAVY_HIT ? "hit-heavy" : "hit-light");
          put(l, { kind: "sound", sound: x.defence ? guardSound(guardProp) : hitSound(prop) });
          if (x.crit) put(l, { kind: "sound", sound: "crit" });
          hitstop(l, weight);
          damage(l, d, through, x.crit ? "crit" : glance ? "glance" : "damage");
          // What the weapon's trait left on them, said with the hit.
          let rider = "";
          if (kit && hasTrait(kit, "venom")) {
            put(l + 100, { kind: "fx", fx: "venom", from: a, to: d, intensity: 1 });
            if (standing(d)) {
              status(l + 100, d, "poison", true);
              const n = traitN(kit, "venom");
              rider = ` and poisons ${object(d)} for ${n === 1 ? "1 turn" : `${n} turns`}`;
            }
          }
          if (kit && hasTrait(kit, "chill")) {
            put(l + 100, { kind: "fx", fx: "chill", from: a, to: d, intensity: 1 });
            if (standing(d)) rider += `. ${owner(d)} weapons wait ${CHILL_TURNS === 1 ? "1 more turn" : `${CHILL_TURNS} more turns`}`;
          }
          // The drain's ribbon and heal play in the mend beat after the blows (the life arrives there).
          if (kit && hasTrait(kit, "drain") && !drainedLater(a)) put(l + 100, { kind: "fx", fx: "lifesteal", from: a, to: d, intensity: 1 });
          const verb = x.crit ? "crits" : glance ? "glances" : "hits";
          const past = x.defence
            ? x.defence.guard === 0
              ? kit && hasTrait(kit, "pierce")
                ? ", piercing the guard"
                : sunder
                  ? ", sundering the guard"
                  : " through the guard"
              : " through the guard"
            : "";
          // The twin's point is said with the blow it follows, so its own small number is explained.
          const again = twinThrough > 0 ? `, then strikes again for ${twinThrough}` : "";
          caption(l, `${owner(a)} ${what} ${verb} for ${through}${past}${again}${rider}`);
        }
      }
      // A crit lands: the impact frame under the freeze, a hard cut low across the target, sparks
      // and a shockwave, the cinematic slam, then slow motion and the push in before the wide shot.
      // The knockout plays its own (knockout(), below) instead.
      if (x.crit) {
        if (kit && hasTrait(kit, "keen")) put(l, { kind: "fx", fx: "keen-glint", from: a, intensity: 2 });
        if (!fin) {
          if (!reduced) put(l, { kind: "impact", ms: DIRECTOR_MS.impact });
          put(l, { kind: "fx", fx: "impact-sparks", from: a, to: d, intensity: 3 });
          put(l, { kind: "fx", fx: "shockwave", from: a, to: d, intensity: 3 });
          put(l, { kind: "sound", sound: "crit-cine" });
          camera(l, "crit-impact", DIRECTOR_MS.critImpactShot);
          camera(l + DIRECTOR_MS.critImpactShot, "crit-push", DIRECTOR_MS.critPush);
          slowmo(l, Math.round(DIRECTOR_MS.critSlow * squeeze), CRIT_RATE);
        }
      }

      // A twin's second blow, right behind the first: its own small gold cut across the first, and
      // its number tagged "twin" (as a crit's says "crit") when the cut is whole. No reel on someone
      // already down.
      if (twinAmount > 0) {
        const t = l + DIRECTOR_MS.twin;
        const lands = t + TWIN_CUT_MS;
        put(t, { kind: "fx", fx: "gilded:twin", from: a, to: d, intensity: 2 });
        put(t, { kind: "sound", sound: "swing" });
        if (twinThrough > 0) {
          if (!felled[d]) put(lands, { kind: "anim", side: d, anim: "hit-light" });
          put(lands, { kind: "sound", sound: hitSound(prop) });
          put(lands, { kind: "number", side: d, value: twinThrough, tone: "damage", tag: "twin" });
          setHp(lands, d, hp[d] - twinThrough);
        } else {
          put(lands, { kind: "number", side: d, value: twinAmount, tone: "block", tag: "twin" });
        }
      }
    }

    /**
     * The knockout lands: they drop where they stand (the ko anim leads, so the stage frames them:
     * focus.ko), the longest impact frame, sparks and a shockwave, the finishing gong, ink spreading
     * under them, then the low shot on the fall in slow motion and the brush title.
     */
    function knockout(k: Side) {
      if (!felled[k]) {
        put(l, { kind: "anim", side: k, anim: "ko" });
        felled[k] = true;
      }
      put(l, { kind: "fx", fx: "finisher", from: other(k), to: k, intensity: 3 });
      if (!reduced) put(l, { kind: "impact", ms: DIRECTOR_MS.finisherImpact });
      put(l, { kind: "fx", fx: "impact-sparks", from: other(k), to: k, intensity: 3 });
      put(l, { kind: "fx", fx: "shockwave", from: other(k), to: k, intensity: 3 });
      put(l, { kind: "sound", sound: "finish" });
      put(l + 150, { kind: "sound", sound: "ko" });
      put(l + 150, { kind: "fx", fx: "ko-ink", from: k, intensity: 3 });
      if (hp[k] !== 0) setHp(l, k, 0);
      camera(l, "finisher", beatEnd - beatStart - l);
      slowmo(l, Math.round(DIRECTOR_MS.koSlow * squeeze), KO_RATE);
      title(l + 200, "ko", DIRECTOR_MS.koTitle, k);
    }
  }

  /** A mirror took the blow: nothing on the holder, the whole hit back at the attacker. */
  function mirrored(x: BlowCue, a: Side, d: Side, l: number, what: string) {
    put(l, { kind: "fx", fx: "mirrored", from: d, to: a, intensity: 3 });
    put(l, { kind: "sound", sound: "block" });
    const back = x.reflect?.damage ?? 0;
    if (back > 0) {
      const t = l + DIRECTOR_MS.answer;
      put(t, { kind: "fx", fx: "hit", from: d, to: a, intensity: back >= HEAVY_HIT ? 2 : 1 });
      put(t, { kind: "anim", side: a, anim: back >= HEAVY_HIT ? "hit-heavy" : "hit-light" });
      put(t, { kind: "sound", sound: "hit-metal" });
      hitstop(t, "hit");
      damage(t, a, back, "damage");
    }
    caption(l, `${owner(d)} Mirror Charm sends ${owner(a).toLowerCase()} ${what} back for ${back}`);
  }

  cues.sort((p, q) => p.at - q.at);
  return { cues, totalMs: total } satisfies CuePlan;
};

/**
 * The intro before turn 1, played during the versus screen: the bars close and the camera cranes
 * from high over the far end down to the wide shot while both fighters strike their stance (the
 * far one first, as the crane passes them), then the bars open on the drum and "Begin".
 */
export function planIntro(opts: { reducedMotion?: boolean } = {}): CuePlan {
  const reduced = opts.reducedMotion === true;
  const total = DIRECTOR_MS.intro;
  const crane = DIRECTOR_MS.introCrane;
  const begin = total - DIRECTOR_MS.introBegin;
  const cues: Cue[] = [];
  if (!reduced) cues.push({ at: 0, kind: "cinema", ms: crane });
  if (reduced) cues.push({ at: 0, kind: "camera", shot: "wide", ms: total });
  else cues.push({ at: 0, kind: "camera", shot: "intro", ms: crane }, { at: crane, kind: "camera", shot: "wide", ms: total - crane });
  cues.push(
    { at: 150, kind: "anim", side: "far", anim: "intro" },
    { at: 450, kind: "anim", side: "near", anim: "intro" },
    { at: begin, kind: "sound", sound: "begin" },
    { at: begin, kind: "title", title: "begin", ms: reduced ? Math.round(DIRECTOR_MS.introTitle * REDUCED_TITLE) : DIRECTOR_MS.introTitle },
  );
  cues.sort((p, q) => p.at - q.at);
  return { cues, totalMs: total };
}

/**
 * What a thrown face means, in a word the HUD shows over the die: a weapon's 6 (or a keen 5) is a
 * Critical worth its whole blow, its 1 a glance for half; a Lucky Roll's 4-6 lands on them for its
 * number, its 1-3 comes back on the thrower.
 */
export function dieRead(atk: Extract<Exchange["attack"], { kind: "swing" | "luck" }>): DieRead {
  if (atk.kind === "luck") {
    if (atk.self > 0) return { word: "Backfire", amount: -atk.self, tone: "bad" };
    return { word: "Lucky", amount: atk.add > 0 ? atk.add : null, tone: "good" };
  }
  if (atk.outcome === "bite") return { word: "Critical", amount: atk.damage > 0 ? atk.damage : null, tone: "good" };
  if (atk.outcome === "glance") return { word: "Half damage", amount: null, tone: "bad" };
  return { word: "Hit", amount: null, tone: "plain" };
}

function nameOf(id: string | undefined): string | null {
  return id ? (getItem(id)?.name ?? null) : null;
}

/** A Gilded perk that left no damage, in a few plain words. */
function perkCaption(owner: string, perk: keyof typeof PERK_LABEL, amount: number | null): string {
  switch (perk) {
    case "echo":
      return `${owner} Echo: next hit +${amount ?? 0}`;
    case "surge":
      return `${owner} Surge: next hit +${amount ?? 0}`;
    case "flow":
      return `${owner} Flow: ready ${amount ?? 0} sooner`;
    case "toll":
      return `${owner} Toll: their card waits ${amount ?? 0} more turn${amount === 1 ? "" : "s"}`;
    default:
      return amount !== null ? `${owner} ${PERK_LABEL[perk]} ${amount}` : `${owner} ${PERK_LABEL[perk]}`;
  }
}

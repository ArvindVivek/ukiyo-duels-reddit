// The ability cut scenes (PLAN 7.3): how each ability's beat LOOKS, for client/three/director.ts.
// Every ability is staged the same three ways, and each in its own shot, pose, color and sound:
// the cast on the caster, the effect crossing to whom it is for (or wrapping the caster, for a self
// buff), and its landing there with the one it lands on reacting. The Firecracker is lit in the
// hand, lobbed across, and bursts on the foe in the close shot on them; a Poison Vial is thrown to
// shatter on them; a Hex Doll flicks a thread over and slams a sigil down under them; and so on.
//
// The fx go out as two cues (fx/spec.ts Emitter.aimed): `special:<id>` with no `to` at the start
// is the cast on the caster; the same id with `to` at the release is the flight and the landing,
// which arrives ABILITY_FLIGHT later. The landing's weight (camera shake, a wash) rides a base cue
// fired at the landing itself (blast, shockwave, venom…).
//
// Pure, like the Director: the scene only writes cues through the kit it is handed, and returns
// when the effect lands, where the Director says what it did (its caption, its lasting state, the
// Firecracker's number). Each staging time below is for the beat at its full length; a turn the
// engine squeezed under its cap (PLAYBACK_CAP_MS) plays the same scene proportionally faster, but
// every flight keeps its own length, so nothing lands before it arrives.
import type { Anim, CameraShot, Cue, FxId, PropClass, Side } from "./contracts";
import { ABILITY_FLIGHT } from "./fx/spec";
import { TIMELINE_MS } from "../../shared/engine/timeline";
import type { SpecialId } from "../../shared/engine/turns";

type Body = Cue extends infer C ? (C extends { at: number } ? Omit<C, "at"> : never) : never;

/** What a scene writes through: the Director's own helpers, so every cue stays inside the beat. */
export interface SceneKit {
  readonly reduced: boolean;
  put(offset: number, cue: Body): void;
  /** A cut scene shot, or `calm` (never a cut scene shot) under reduced motion. */
  camera(offset: number, shot: CameraShot, ms: number, calm: CameraShot): void;
  hitstop(offset: number, weight: "hit" | "crit"): void;
  slowmo(offset: number, ms: number, rate: number): void;
}

export interface SceneCast {
  effect: SpecialId;
  /** The caster, and the other side. */
  s: Side;
  t: Side;
  /** What the caster holds: the card's prop family and the card itself. */
  prop: PropClass;
  card: string;
  /** The Firecracker's damage: 0 when it bursts in the foe's smoke (then the foe never flinches). */
  blast?: number;
  /** The beat's length: TIMELINE_MS.special, more for a Firecracker or Loaded Dice, less under the cap. */
  ms: number;
}

/**
 * The cast's fx wait this long into the beat, until the pose has lifted the card up: the hand anchor
 * is read when a cue spawns, so sparks born on the first frame would hang at the hip (the cast and
 * windup clips reach their held pose about 300 ms in).
 */
export const CAST_SETTLE = 300;

/** The impact frame on the Firecracker's burst: as long as a crit's (DIRECTOR_MS.impact). */
const BURST_FLASH = 70;
/** The slow motion over the burst, as the paper and sparks fly: half speed reads as weight (costs 400 ms). */
const BURST_SLOW = 400;
const BURST_RATE = 0.5;
/** Focus: the clock slows as the eyes open (the time it buys), costing 300 ms of the beat. */
const FOCUS_SLOW = 300;
const FOCUS_RATE = 0.5;

/**
 * Loaded Dice at full length: the dice weighed in the palm for 0.7 s (the charge, then the dice
 * clip letting go 450 ms in), both thrown, and the kept one marked once both faces have sat still
 * for 300 ms, long enough to compare.
 */
export const LOADED_THROW = 700;
const LOADED_COMPARE = 300;
export const LOADED_KEEP = LOADED_THROW + TIMELINE_MS.tumble + LOADED_COMPARE;

/**
 * Where each ability lets go at full length: the moment the aimed cue goes out, its flight
 * (ABILITY_FLIGHT) starting. Each sits on its pose's release: the throw clip lets go about 160 ms
 * in, the dice clip about 450 ms in, a mie snaps 16-23% in.
 */
export const ABILITY_RELEASE: Readonly<Record<SpecialId, number>> = {
  // Lit at 0, the fuse spits in the wind-up for 0.9 s, then the throw at 900 lets go 160 ms later.
  firecracker: 1060,
  // The vial shown for 0.6 s, then thrown the same way.
  poison: 760,
  // Cast at 0, then the point (mie-point) at 450 snaps about 330 ms later.
  hex: 780,
  // The fan drawn to the face, then snapped open (mie-fan at 350) about 310 ms later.
  frost: 660,
  // The breath (charge), the horn to the lips at 700, the blast 100 ms later.
  "battle-cry": 800,
  // The bow, then the arms thrown wide (mie-arms at 900) a quarter second later: the plates slam on.
  oath: 1150,
  // The bomb tossed underhand at 0 leaves the hand halfway through the dice clip.
  smoke: 450,
  // Cast at 0, the mirror raised (guard) at 800.
  mirror: 800,
  // The herb eaten (1 s), then the glare at 1000 snaps open a quarter second later.
  focus: 1250,
  // The breath (charge), then the stamp at 1000.
  "second-wind": 1000,
  // Three strokes of the stone, then the point at 1000 snaps the honed edge up 300 ms later.
  whetstone: 1300,
  // The keep (LOADED_KEEP, above): both faces sat still, then the better one marked.
  "loaded-die": LOADED_KEEP,
  // The Lucky Charm's shatter in its saved beat (gathered light for 450 ms first).
  "iron-will": 450,
  // Never played as a scene (a Lucky Roll has no beat of its own; the Ox is passive).
  gamble: 600,
  ox: 600,
};

/** The beat a scene was staged for: the Firecracker's carries its burst, Loaded Dice its two throws. */
export function abilityNominal(effect: SpecialId): number {
  if (effect === "firecracker") return TIMELINE_MS.special + TIMELINE_MS.blastLead;
  if (effect === "loaded-die") return TIMELINE_MS.loaded;
  if (effect === "iron-will") return TIMELINE_MS.saved;
  return TIMELINE_MS.special;
}

/** The staging scale for a beat of `ms`: 1 at full length, less under the cap. */
function scaleOf(effect: SpecialId, ms: number): number {
  return Math.min(1, ms / abilityNominal(effect));
}

/** When the ability lands, in ms from its beat's start: its release (scaled), then its flight. */
export function abilityLands(effect: SpecialId, ms: number): number {
  return Math.round(ABILITY_RELEASE[effect] * scaleOf(effect, ms)) + ABILITY_FLIGHT[effect];
}

/** When it lets go (its aimed cue). */
export function abilityRelease(effect: SpecialId, ms: number): number {
  return Math.round(ABILITY_RELEASE[effect] * scaleOf(effect, ms));
}

/** Loaded Dice's throw in a beat of `ms` (sooner under the cap). */
export function loadedThrow(ms: number): number {
  return Math.round(LOADED_THROW * scaleOf("loaded-die", ms));
}

/** Its keep: the tumble never scales (the stage's die takes it whole), the look before it does. */
export function loadedKeep(ms: number): number {
  return loadedThrow(ms) + TIMELINE_MS.tumble + Math.round(LOADED_COMPARE * scaleOf("loaded-die", ms));
}

/**
 * Stage one ability's beat. Returns the landing offset (abilityLands): the Director says what it did
 * there. The Firecracker's damage number, the lasting states and the captions are the Director's.
 */
export function stageAbility(kit: SceneKit, c: SceneCast): number {
  const { effect, s, t, prop, card, ms } = c;
  const k = scaleOf(effect, ms);
  const T = (x: number) => Math.round(x * k);
  const R = abilityRelease(effect, ms);
  const L = abilityLands(effect, ms);
  const fx = `special:${effect}` as FxId;
  const over = (side: Side): CameraShot => (side === "near" ? "over-near" : "over-far");
  const pose = (offset: number, side: Side, anim: Anim) => kit.put(offset, { kind: "anim", side, anim });
  const hold = (offset: number, anim: Anim) => kit.put(offset, { kind: "anim", side: s, anim, prop, card });
  const sound = (offset: number, id: Extract<Body, { kind: "sound" }>["sound"]) => kit.put(offset, { kind: "sound", sound: id });
  const base = (offset: number, id: FxId, to: Side | null, intensity: 1 | 2 | 3) =>
    kit.put(offset, { kind: "fx", fx: id, from: s, ...(to ? { to } : {}), intensity });
  const end = ms;

  // Every scene: the special's rising koto run as the card comes up in the wide shot, then the cut
  // to the caster on that action with the cast drawn round them, then the aimed cue. (The cut has
  // to wait for the cast cue: it names the caster the close shots frame.)
  const C0 = T(CAST_SETTLE);
  kit.camera(0, "wide", C0, "wide");
  kit.put(C0, { kind: "fx", fx, from: s, intensity: 2 });
  sound(0, "special");
  const aim = (to: Side) => kit.put(R, { kind: "fx", fx, from: s, to, intensity: 2 });

  switch (effect) {
    case "firecracker": {
      // Lit and held up in the wind-up, the fuse spitting, in the hero shot on the caster; the camera
      // drops behind them for the lob, cuts across the foe as it bursts on them, then pushes in.
      kit.camera(C0, "special", T(950) - C0, "special");
      hold(0, "windup");
      sound(T(450), "whoosh");
      hold(T(900), "throw");
      kit.camera(T(950), over(s), L - 80 - T(950), over(s));
      aim(t);
      sound(R, "swing");
      kit.camera(L - 80, "crit-impact", 400, over(s));
      kit.camera(L + 320, "crit-push", end - L - 320, over(s));
      base(L, "blast", t, 3);
      if (!c.blast) {
        // Into the foe's smoke: it bursts in the cloud, and nothing in there is hit.
        sound(L, "hit-cloth");
        break;
      }
      base(L, "impact-sparks", t, 3);
      if (!kit.reduced) kit.put(L, { kind: "impact", ms: BURST_FLASH });
      kit.hitstop(L, "crit");
      kit.slowmo(L, BURST_SLOW, BURST_RATE);
      sound(L, "crit");
      sound(L, "crit-cine");
      pose(L, t, "hit-crit");
      break;
    }
    case "poison": {
      // The vial held up, dripping, low and tight on the caster; thrown from behind them; it
      // shatters on the foe as the camera pushes in on them.
      kit.camera(C0, "crit-windup", T(600) - C0, "special");
      hold(0, "mie-glare");
      hold(T(600), "throw");
      kit.camera(T(600), over(s), L - 60 - T(600), over(s));
      aim(t);
      sound(R, "swing");
      kit.camera(L - 60, "crit-push", end - L + 60, over(s));
      base(L, "venom", t, 2);
      sound(L, "poison");
      sound(L, "hit-cloth");
      pose(L, t, "hit-light");
      break;
    }
    case "hex": {
      // The doll raised in the hero shot, then the point; the thread comes at the camera from behind
      // the foe, then the low cut across them as the sigil slams down, and the slow push.
      kit.camera(C0, "special", T(700) - C0, "special");
      hold(0, "cast");
      pose(T(450), s, "mie-point");
      kit.camera(T(700), over(t), L - 60 - T(700), over(s));
      aim(t);
      sound(R, "whoosh");
      kit.camera(L - 60, "crit-impact", 560, over(s));
      kit.camera(L + 500, "crit-push", end - L - 500, over(s));
      base(L, "hexed", t, 2);
      sound(L, "crit-cine");
      pose(L, t, "hit-heavy");
      break;
    }
    case "frost": {
      // The fan drawn up to the face (a drink's lift) in the low close shot, then snapped open: the
      // gust races away from the camera to the foe, who braces stiff in the push on them.
      kit.camera(C0, "crit-windup", T(560) - C0, "special");
      hold(0, "drink");
      pose(T(350), s, "mie-fan");
      sound(T(300), "whoosh");
      kit.camera(T(560), over(s), L - 40 - T(560), over(s));
      aim(t);
      kit.camera(L - 40, "crit-push", end - L + 40, over(s));
      base(L, "chill", t, 2);
      sound(L, "hit-cloth");
      sound(L, "lock");
      pose(L, t, "brace");
      pose(Math.min(end - 1, L + T(800)), t, "ready");
      break;
    }
    case "battle-cry": {
      // The breath drawn in low and tight; the horn to the lips; the blast seen from behind the foe,
      // its rings racing at the camera and the foe bracing, and the caster's fury (the lion's toss) in
      // the same shot, face on. (A close shot filled with the hat; the wide cut it once ended on saw a
      // near caster from behind, the tossed hat a disk over a third of the frame.)
      kit.camera(C0, "crit-windup", T(780) - C0, "special");
      hold(0, "charge");
      hold(T(700), "drink");
      kit.camera(T(780), over(t), end - T(780), over(t));
      aim(t);
      base(R, "shockwave", null, 2);
      sound(R, "finish");
      pose(L, t, "brace");
      pose(Math.min(end - 1, L + T(700)), t, "ready");
      pose(T(1500), s, "mie-lion");
      break;
    }
    case "oath": {
      // The bow with the vow in hand and the arms thrown wide, from low (a high shot would see only the
      // top of the head), the plates rising round them; the plates slam on in the low cut across them,
      // a ward of iron light; the push on the armored stand. No hero shot: on a far caster it looks
      // past the back of the head, and squeezed between the two it held for 50 ms, a flash.
      kit.camera(C0, "crit-windup", R - C0, "special");
      hold(0, "cast");
      pose(0, s, "bow");
      pose(T(900), s, "mie-arms");
      aim(s);
      kit.camera(R, "crit-impact", L + 520 - R, "special");
      kit.camera(L + 520, "crit-push", end - L - 520, "special");
      base(L, "ward", s, 2);
      sound(L, "hit-metal");
      sound(L, "block");
      break;
    }
    case "smoke": {
      // The bomb tossed down at the feet in the hero shot; the pop and the cloud seen from the foe's
      // side as it swallows the caster, who crouches out of sight inside it.
      kit.camera(C0, "special", T(650) - C0, "special");
      hold(0, "dice");
      sound(T(150), "whoosh");
      aim(s);
      sound(R, "swing");
      kit.camera(T(650), over(t), end - T(650), over(t));
      base(L, "shockwave", null, 1);
      sound(L, "crit-cine");
      sound(L, "hit-cloth");
      pose(L, s, "brace");
      pose(Math.min(end - 1, L + T(1300)), s, "ready");
      break;
    }
    case "mirror": {
      // The charm caught in the hero shot; raised as a guard in the low cut, the kaleidoscope turning
      // round them; then the mirror's flash seen from the foe's side, the one it will answer.
      kit.camera(C0, "special", R - C0, "special");
      hold(0, "cast");
      pose(R, s, "guard");
      aim(s);
      kit.camera(R, "crit-impact", L + 200 - R, "special");
      kit.camera(L + 200, over(t), end - L - 200, over(t));
      base(L, "mirrored", s, 2);
      sound(L, "lifesteal");
      sound(L, "block");
      pose(Math.min(end - 1, R + T(900)), s, "ready");
      break;
    }
    case "focus": {
      // The herb eaten in the slow low close shot, the ink drawn to the head; the eyes snap open
      // (the glare) in a hard cut, the clock slowing; then the focused stand from the foe's side.
      kit.camera(C0, "crit-windup", R - C0, "special");
      hold(0, "eat");
      pose(T(1000), s, "mie-glare");
      aim(s);
      kit.camera(R, "crit-impact", T(600), "special");
      kit.camera(R + T(600), over(t), end - R - T(600), over(t));
      sound(L, "lock");
      kit.slowmo(L, FOCUS_SLOW, FOCUS_RATE);
      break;
    }
    case "second-wind": {
      // The breath (charge) in the hero shot, the scroll in hand; the stamp, and the whirlwind
      // spins up round them as the camera pushes in; the wind bursts out over the deck.
      kit.camera(C0, "special", R - C0, "special");
      hold(0, "cast");
      pose(0, s, "charge");
      pose(R, s, "mie-stamp");
      aim(s);
      sound(T(700), "whoosh");
      kit.camera(R, "crit-push", end - R, "special");
      base(L, "cleanse", null, 1);
      sound(L, "heal");
      break;
    }
    case "whetstone": {
      // Three strokes of the stone down the edge in the low close shot, each a scrape of sparks; the
      // honed edge pointed up in the hard cut, the glint; then seen from the foe's side, the point
      // on them (the point turns the caster away from a hero shot).
      kit.camera(C0, "crit-windup", R - C0, "special");
      hold(0, "cast");
      pose(0, s, "brace");
      for (const at of [150, 450, 750]) sound(T(at), "hit-metal");
      pose(T(1000), s, "mie-point");
      aim(s);
      kit.camera(R, "crit-impact", T(600), "special");
      kit.camera(R + T(600), over(t), end - R - T(600), over(t));
      base(L, "keen-glint", null, 2);
      sound(L, "swing");
      break;
    }
    case "loaded-die": {
      // The dice weighed in the palm (charge) low and tight; then the wide shot for both throws
      // (the Director plays the dice), and the kept face marked with a gold ring and a clack.
      const throwAt = loadedThrow(ms);
      kit.camera(C0, "crit-windup", throwAt - C0, "special");
      hold(0, "charge");
      hold(Math.max(0, throwAt - 450), "dice");
      aim(s);
      sound(L, "lock");
      break;
    }
    case "iron-will": {
      // The Lucky Charm (its saved beat): light drawn into the charm in the hero shot, then it
      // shatters in the low cut across them, the clock held, and the push in on the one still standing.
      kit.camera(C0, "special", R - C0, "special");
      hold(0, "charge");
      aim(s);
      kit.camera(R, "crit-impact", T(500), "special");
      kit.camera(R + T(500), "crit-push", end - R - T(500), "special");
      base(R, "saved", null, 3);
      kit.hitstop(R, "crit");
      sound(R, "gong");
      sound(R, "crit-cine");
      pose(R, s, "mie-glare");
      break;
    }
    case "gamble":
    case "ox":
      kit.camera(C0, "special", end - C0, "special");
      hold(0, "cast");
      aim(t);
      break;
  }
  return L;
}

/**
 * A Firecracker the engine did not pair with an ability beat (TIMELINE_MS.blast): the throw at once,
 * the same flight and burst. Returns the burst's offset.
 */
export function stageBlast(kit: SceneKit, s: Side, t: Side, ms: number): number {
  const k = Math.min(1, ms / TIMELINE_MS.blast);
  const R = Math.round(160 * k);
  const L = R + ABILITY_FLIGHT.firecracker;
  const over: CameraShot = s === "near" ? "over-near" : "over-far";
  kit.put(0, { kind: "anim", side: s, anim: "throw", prop: "thrown", card: "firecracker" });
  kit.put(0, { kind: "sound", sound: "special" });
  kit.camera(0, over, L - 80, over);
  kit.put(R, { kind: "fx", fx: "special:firecracker", from: s, to: t, intensity: 2 });
  kit.put(R, { kind: "sound", sound: "swing" });
  kit.camera(L - 80, "crit-impact", 400, over);
  kit.camera(L + 320, "crit-push", ms - L - 320, over);
  kit.put(L, { kind: "fx", fx: "blast", from: s, to: t, intensity: 3 });
  kit.put(L, { kind: "fx", fx: "impact-sparks", from: s, to: t, intensity: 3 });
  if (!kit.reduced) kit.put(L, { kind: "impact", ms: BURST_FLASH });
  kit.hitstop(L, "crit");
  kit.put(L, { kind: "sound", sound: "crit" });
  kit.put(L, { kind: "anim", side: t, anim: "hit-crit" });
  return L;
}

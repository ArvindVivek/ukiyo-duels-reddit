// The code-driven pose library: every contract `Anim` as a few keyframed poses with eased blends,
// and the per-fighter track that crossfades between them on the stage clock. Pure (no three.js):
// the fighter model only copies the evaluated Pose onto its bones.
//
// Timing is matched to engine/timeline.ts: a blow lands `TIMELINE_MS.impact` after it starts, so
// every melee contact key sits at about that (the keys were drawn for 250 ms; `swingMs` stretches
// each melee swing to the engine's landing). Thrown and shot weapons release early and the flight
// takes the rest.
import type { Anim } from "./contracts";
import { TIMELINE_MS } from "../../shared/engine/timeline";
import { BOLT_RELEASE } from "./fx/spec";
import { BONE_OFFSET, FAN_INDEX, GROUND_INDEX, MANE_INDEX, SHIN_LENGTH, JOINTS, POSE_LENGTH, TWO_HAND_INDEX, rotIndex, newPose, type JointName, type Pose } from "./rig";

type V3 = readonly [number, number, number];
/**
 * `twoHand` (0-1, default 0): how far the free hand reaches onto a two-handed weapon's grip (ik.ts).
 * It only acts while the fighter holds a prop with an off-hand grip (props.ts OFF_HAND_GRIP), so a
 * stance can ask for it without caring what is held. `fan` and `mane` (default 0) bring out the
 * emote props (emoteProps.ts), so only the clips that set them show them (rig.ts).
 */
export type PoseSpec = Partial<Record<JointName, V3>> & { root?: V3; ground?: number; twoHand?: number; fan?: number; mane?: number };

export type EaseName = "linear" | "in" | "out" | "inOut" | "back";

export interface ClipKey {
  /** 0-1 along the clip. */
  t: number;
  pose: PoseSpec;
  /** The easing INTO this key from the one before. */
  ease?: EaseName;
}

export interface ClipSpec {
  ms: number;
  loop: boolean;
  /** What a one-shot clip hands over to when it ends; null holds its last key. */
  then: Anim | null;
  /** Crossfade into this clip, in ms. Hits snap in; idles drift. */
  blendIn: number;
  keys: ClipKey[];
  /** Hide the held prop for this part of the clip (it left the hand: a thrown kunai, the dice). */
  hideProp?: readonly [number, number];
  /** A hit: the fighter flashes washi-white for a moment. */
  flash?: boolean;
}

// ---- stances -----------------------------------------------------------------------------------

const REST: PoseSpec = {
  armL: [0.05, 0, 0.12],
  foreL: [-0.12, 0, 0],
  armR: [0.05, 0, -0.12],
  foreR: [-0.12, 0, 0],
  ground: 1,
};

const IDLE: PoseSpec = {
  ...REST,
  hips: [0, 0.12, 0],
  chest: [0.02, -0.1, 0],
  legL: [-0.08, 0, 0.05],
  shinL: [0.1, 0, 0],
  legR: [0.08, 0, -0.05],
  shinR: [0.06, 0, 0],
};

/** The fighting stance: left foot forward, weapon hand up, knees soft. */
const READY: PoseSpec = {
  hips: [0, 0.28, 0],
  spine: [0.08, 0, 0],
  chest: [0.04, -0.22, 0],
  head: [-0.04, -0.06, 0],
  armL: [-0.45, 0, 0.32],
  foreL: [-0.95, 0, 0],
  armR: [-0.4, 0, -0.28],
  foreR: [-1.0, 0, 0],
  handR: [0.55, 0, 0],
  legL: [-0.38, 0, 0.1],
  shinL: [0.5, 0, 0],
  legR: [0.25, 0, -0.1],
  shinR: [0.35, 0, 0],
  ground: 1,
};

/** Both hands on the weapon: the ready stance with the off hand on a two-handed grip. */
const READY_GRIP: PoseSpec = { ...READY, twoHand: 1 };

const READY_LOW: PoseSpec = {
  ...READY,
  spine: [0.12, 0, 0],
  legL: [-0.45, 0, 0.1],
  shinL: [0.62, 0, 0],
  legR: [0.3, 0, -0.1],
  shinR: [0.45, 0, 0],
};

const LUNGE_LEGS: PoseSpec = {
  legL: [-0.85, 0, 0.08],
  shinL: [0.85, 0, 0],
  legR: [0.45, 0, -0.08],
  shinR: [0.2, 0, 0],
};

const READY_LOW_GRIP: PoseSpec = { ...READY_LOW, twoHand: 1 };

/** The guard: shield arm up across the body, knees down. A guard that breaks starts here. */
const GUARD: PoseSpec = { ...READY_LOW, spine: [0.18, 0, 0], chest: [0.05, -0.1, 0], armL: [-1.35, 0, 0.15], foreL: [-0.35, 0, 0], handL: [0, 0, 0], armR: [-0.35, 0, -0.3], foreR: [-1.1, 0, 0] };

/** The kabuki stance: feet wide and planted, knees out over the toes. */
const WIDE: PoseSpec = {
  hips: [0, 0.15, 0],
  legL: [-0.32, 0, 0.42],
  shinL: [0.62, 0, 0],
  legR: [0.12, 0, -0.42],
  shinR: [0.62, 0, 0],
};

/** A knee drawn up before a stamp (the other foot carries the body). */
const LIFT_L: PoseSpec = { legL: [-1.35, 0, 0.3], shinL: [1.55, 0, 0] };
const LIFT_R: PoseSpec = { legR: [-1.35, 0, -0.3], shinR: [1.55, 0, 0] };

const STEP_A: PoseSpec = { ...IDLE, legL: [-0.5, 0, 0.04], shinL: [0.3, 0, 0], legR: [0.4, 0, -0.04], shinR: [0.5, 0, 0], armL: [0.35, 0, 0.12], armR: [-0.35, 0, -0.12] };
const STEP_B: PoseSpec = { ...IDLE, legL: [0.4, 0, 0.04], shinL: [0.5, 0, 0], legR: [-0.5, 0, -0.04], shinR: [0.3, 0, 0], armL: [-0.35, 0, 0.12], armR: [0.35, 0, -0.12] };

const LYING: PoseSpec = {
  root: [0, -0.74, -0.95],
  hips: [-1.5, 0.1, 0.05],
  spine: [-0.05, 0, 0],
  chest: [0, 0, 0],
  head: [0.25, 0.4, 0],
  armL: [-0.2, 0, 1.25],
  foreL: [-0.3, 0, 0],
  armR: [-0.3, 0, -1.1],
  foreR: [-0.5, 0, 0],
  legL: [-0.2, 0, 0.15],
  shinL: [0.35, 0, 0],
  legR: [0.05, 0, -0.1],
  shinR: [0.1, 0, 0],
  ground: 0,
};

const KNEEL: PoseSpec = {
  spine: [0.4, 0, 0],
  chest: [0.2, 0, 0],
  head: [0.5, 0, 0],
  armL: [-0.55, 0, 0.12],
  foreL: [-0.9, 0, 0],
  armR: [-0.2, 0, -0.15],
  foreR: [-0.3, 0, 0],
  legL: [-1.4, 0, 0.12],
  shinL: [1.4, 0, 0],
  legR: [0.15, 0, -0.08],
  shinR: [1.7, 0, 0],
  ground: 1,
};

/**
 * How far back a crit's skid carries the fighter, meters. A meter slid them out of the crit push-in's
 * frame (and toward the arena's edge strips); half a meter still reads as knocked back.
 */
const CRIT_SLIDE = 0.48;
/**
 * How far a crit spins its target in the air, radians at the hips (about 50 degrees): enough to show
 * the back of the shoulder to the camera, short of a full turn that would read as a dodge.
 */
const CRIT_SPIN = 0.85;

/**
 * A crit's target at the top of the lift: turned by the blow, arched back, arms and a knee flung out.
 * The head tucks against the arch so the face stays level and on the opponent: the close-up camera
 * sits a little under the head, and a head thrown back with the spine (1.7 rad in all) turned the face
 * to the sky, leaving only the hood in frame, which read as the fighter's back (hitFacing.test).
 */
const CRIT_AIR: PoseSpec = {
  ...READY,
  hips: [0, 0.28 - CRIT_SPIN, 0],
  spine: [-0.65, 0, 0.1],
  chest: [-0.38, 0.4, 0],
  head: [0.7, 0, 0.12],
  armL: [-1.4, 0, 1.45],
  foreL: [-0.2, 0, 0],
  armR: [-1.2, 0, -1.4],
  foreR: [-0.25, 0, 0],
  legL: [-0.85, 0, 0.2],
  shinL: [0.6, 0, 0],
  legR: [0.2, 0, -0.14],
  shinR: [0.3, 0, 0],
  ground: 0,
};

/** The crossbow clip's length: the held aim (fx/spec.ts BOLT_RELEASE) and the kick's recovery. */
const XBOW_MS = 1100;
/** Release to the top of the kick: quick enough to read as the trigger's snap, not a lift. */
const XBOW_KICK_MS = 25;

/** The crossbow at the shoulder: stock level along the line of fire, cheek down to it, feet braced. */
const XBOW_AIM: PoseSpec = {
  ...READY_LOW,
  twoHand: 1,
  spine: [0.12, 0, 0],
  chest: [0, 0.4, 0],
  head: [0.2, 0.2, -0.1],
  armL: [-1.5, 0, -0.3],
  foreL: [-0.9, 0, 0],
  handL: [0.85, 0, 0],
  armR: [-1.1, 0, -0.2],
  foreR: [-0.6, 0, 0],
};

/**
 * A charge's gather: deep, wide and still, elbows driven back so the fists sit on the hips, the chin
 * kept up so the glare shows under the hat brim (a deeper bow hid the face and read as a slump).
 */
const CHARGE_GATHER: PoseSpec = {
  ...WIDE,
  hips: [0, 0, 0],
  spine: [0.2, 0, 0],
  chest: [0.1, 0, 0],
  head: [-0.12, 0, 0],
  armL: [0.75, 0, 0.3],
  foreL: [-1.9, 0, 0],
  armR: [0.75, 0, -0.3],
  foreR: [-1.9, 0, 0],
  legL: [-0.45, 0, 0.45],
  shinL: [0.9, 0, 0],
  legR: [-0.05, 0, -0.45],
  shinR: [0.9, 0, 0],
};

/** The stamp's squat: knees wide and deep, hands on them. */
const STAMP_SQUAT: PoseSpec = {
  spine: [0.3, 0, 0],
  chest: [0.12, 0, 0],
  head: [0.2, 0, 0],
  armL: [-0.65, 0, 0.32],
  foreL: [-0.25, 0, 0],
  armR: [-0.65, 0, -0.32],
  foreR: [-0.25, 0, 0],
  legL: [-0.55, 0, 0.62],
  shinL: [1.15, 0, 0],
  legR: [-0.55, 0, -0.62],
  shinR: [1.15, 0, 0],
};
const STAMP_LIFT: PoseSpec = { legR: [-0.9, 0, -0.95], shinR: [0.7, 0, 0], legL: [-0.2, 0, 0.2], shinL: [0.35, 0, 0] };
const STAMP_HELD: PoseSpec = { ...STAMP_SQUAT, spine: [0.22, 0, 0], chest: [0.02, 0, 0], head: [-0.3, 0, 0.14] };

/**
 * The lion dance: low and wide, hands braced on the thighs, so the circle is all head and torso. The
 * red and white mane (emoteProps.ts) is up for the whole dance.
 */
const LION: PoseSpec = { ...WIDE, mane: 1, hips: [0, 0, 0], armL: [-0.5, 0, 0.45], foreL: [-0.5, 0, 0], armR: [-0.5, 0, -0.45], foreR: [-0.5, 0, 0] };
const LION_HELD: PoseSpec = { ...LION, spine: [-0.15, 0, 0], chest: [-0.22, 0, 0], head: [-0.5, 0.1, 0.12], armR: [-2.4, 0, -0.45], foreR: [-0.35, 0, 0], handR: [0, 0, -0.6] };

/**
 * A crit's coil (the windup clip): weight sunk onto the back leg, hips and chest turned so the weapon
 * shoulder goes back, the weapon arm cocked up behind the head and the off hand reaching for the
 * opponent, while the head turns the other way to stay on them. The arms stay within about 1.3 rad of
 * every attack's first key, so whichever swing follows takes it over in its own blend without a snap
 * (pinned in poses.test).
 */
const COIL: PoseSpec = {
  ...READY_LOW,
  twoHand: 1,
  root: [0, 0, -0.18],
  hips: [0, 0.12, 0],
  spine: [-0.04, -0.3, 0],
  chest: [-0.12, -0.5, 0.06],
  head: [0.08, 0.66, -0.04],
  armR: [-1.25, 0, -0.55],
  foreR: [-1.6, 0, 0],
  handR: [1.0, 0, 0],
  armL: [-1.35, 0, 0.6],
  foreL: [-0.45, 0, 0],
  legL: [-0.52, 0, 0.14],
  shinL: [0.02, 0, 0],
  legR: [-0.2, 0, -0.14],
  shinR: [0.9, 0, 0],
};
/** The coil at its fullest, just before the swing: a touch deeper, further round, the chin lower. */
const COIL_DEEP: PoseSpec = { ...COIL, root: [0, 0, -0.22], hips: [0, 0.08, 0], chest: [-0.15, -0.56, 0.08], head: [0.12, 0.76, -0.06], armR: [-1.32, 0, -0.6], foreR: [-1.68, 0, 0], legL: [-0.58, 0, 0.14], shinL: [0.04, 0, 0], legR: [-0.25, 0, -0.14], shinR: [1.0, 0, 0] };
/** The tremble of power held back: the weapon arm and chest shake by a few hundredths of a radian. */
const COIL_SHAKE: PoseSpec = { ...COIL_DEEP, chest: [-0.12, -0.54, 0.11], armR: [-1.37, 0, -0.57], handR: [1.07, 0, 0] };

/** How many shakes the coil's last stretch holds: about 21 ms apart, so 43 ms in the director's half-speed beat (a shiver, not a wobble). Even, so the last key is the still coil. */
const COIL_SHAKES = 14;

/**
 * A swing authored for a 250 ms contact, stretched so its contact lands on the engine's impact: the
 * whole draw, cut and follow-through slow together, so the blow reads and still connects on time.
 */
const swingMs = (authored: number): number => Math.round((authored * TIMELINE_MS.impact) / 250);

/**
 * The intro's held mie: deep and wide, the weapon raised high behind the head, the free hand thrust
 * out palm first at the opponent, the chest open and the chin down with the head cocked. Unlike the six
 * Fan poses it is all reach: one arm up and back, one arm out, nothing drawn in to the body.
 */
const INTRO_MIE: PoseSpec = {
  ...WIDE,
  hips: [0, 0.32, 0],
  spine: [0.12, 0, 0],
  chest: [-0.14, -0.32, 0.08],
  head: [0.14, 0.02, -0.2],
  armR: [-2.55, 0, -0.55],
  foreR: [-0.5, 0, 0],
  handR: [0.75, 0, -0.3],
  armL: [-1.45, 0, 0.12],
  foreL: [-0.06, 0, 0],
  handL: [0, 0, 0.55],
  legL: [-0.45, 0, 0.5],
  shinL: [0.95, 0, 0],
  legR: [0.02, 0, -0.5],
  shinR: [0.82, 0, 0],
};

/**
 * The victory's held pose: planted wide, chest out, the weapon thrust straight up at the sky, the free
 * fist on the hip and the chin up to the crowd.
 */
const TRIUMPH: PoseSpec = {
  ...WIDE,
  hips: [0, 0.1, 0],
  spine: [-0.08, 0, 0],
  chest: [-0.24, -0.12, 0],
  head: [-0.28, 0.24, -0.08],
  armR: [-2.95, 0, -0.32],
  foreR: [-0.12, 0, 0],
  handR: [0.45, 0, 0],
  armL: [0.6, 0, 0.38],
  foreL: [-1.85, 0, 0],
};

/**
 * Down on one knee: the front foot planted, the back knee on the deck, the body folded low over the
 * front thigh with the head bowed, and the weapon hand flat on the ground holding the fighter up.
 * The hips lean in too (the legs are counter-rotated to keep the feet where they were), because the
 * spine alone could not bring the shoulder low enough for the hand to reach the deck.
 */
const DEFEAT_KNEEL: PoseSpec = {
  hips: [0.35, 0, 0],
  spine: [0.6, 0, 0],
  chest: [0.3, 0, 0],
  head: [0.6, 0, 0],
  armR: [-1.45, 0, -0.12],
  foreR: [-0.15, 0, 0],
  handR: [0.6, 0, 0],
  armL: [-0.2, 0, 0.2],
  foreL: [-2.0, 0, 0],
  legL: [-2.05, 0, 0.15],
  shinL: [1.25, 0, 0],
  legR: [0.25, 0, -0.1],
  shinR: [1.0, 0, 0],
  ground: 1,
};

/**
 * A kabuki freeze (mie): from ready, a wind-up with a knee drawn up, the stamp lands with the head
 * still turned `away`, the head snaps round into the held pose (the overshoot of "back" sells the
 * snap), a dead-still hold of about half the clip, then a settle back to ready.
 */
function mie(ms: number, p: { wind: PoseSpec; held: PoseSpec; away: V3 }): ClipSpec {
  return {
    ms,
    loop: false,
    then: "ready",
    blendIn: 90,
    keys: [
      { t: 0, pose: READY },
      { t: 0.09, ease: "out", pose: p.wind },
      { t: 0.16, ease: "in", pose: { ...p.held, head: p.away } },
      { t: 0.23, ease: "back", pose: p.held },
      { t: 0.68, pose: p.held },
      { t: 1, pose: READY },
    ],
  };
}

/** `n` linear keys from `from` to 1 that alternate `shook` and `still`, ending on `still`. */
function shakes(from: number, n: number, still: PoseSpec, shook: PoseSpec): ClipKey[] {
  return Array.from({ length: n }, (_, i) => ({ t: i === n - 1 ? 1 : from + ((1 - from) * (i + 1)) / n, ease: "linear" as const, pose: i % 2 === 0 ? shook : still }));
}

// ---- the clips -----------------------------------------------------------------------------------

export const CLIPS: Readonly<Record<Anim, ClipSpec>> = {
  idle: {
    ms: 2600,
    loop: true,
    then: null,
    blendIn: 320,
    keys: [
      { t: 0, pose: IDLE },
      { t: 0.5, pose: { ...IDLE, chest: [0.06, -0.1, 0], head: [-0.04, 0, 0], armL: [0.02, 0, 0.15], armR: [0.02, 0, -0.15] } },
    ],
  },
  ready: {
    ms: 1300,
    loop: true,
    then: null,
    blendIn: 200,
    keys: [
      { t: 0, pose: READY_GRIP },
      { t: 0.5, pose: READY_LOW_GRIP },
    ],
  },
  "walk-in": {
    ms: 1100,
    loop: false,
    then: "ready",
    blendIn: 120,
    keys: [
      { t: 0, pose: { ...STEP_A, root: [0, 0, -2.4] } },
      { t: 0.25, pose: { ...STEP_B, root: [0, 0, -1.8] }, ease: "linear" },
      { t: 0.5, pose: { ...STEP_A, root: [0, 0, -1.2] }, ease: "linear" },
      { t: 0.75, pose: { ...STEP_B, root: [0, 0, -0.5] }, ease: "linear" },
      { t: 1, pose: READY_GRIP, ease: "out" },
    ],
  },
  bow: {
    ms: 1300,
    loop: false,
    then: "ready",
    blendIn: 180,
    // A warrior's bow: the back folds but the eyes stay on the foe, so the head lifts against the fold.
    // The Oath plays it under the low crit-windup shot, and a head folded with the spine (1.1 rad in
    // all) pointed at the deck, leaving only the crown of the hood in frame (hitFacing.test).
    keys: [
      { t: 0, pose: REST },
      { t: 0.3, pose: { ...REST, spine: [0.55, 0, 0], chest: [0.3, 0, 0], head: [-0.45, 0, 0], armL: [0.25, 0, 0.05], armR: [0.25, 0, -0.05] } },
      { t: 0.7, pose: { ...REST, spine: [0.55, 0, 0], chest: [0.3, 0, 0], head: [-0.4, 0, 0], armL: [0.25, 0, 0.05], armR: [0.25, 0, -0.05] } },
      { t: 1, pose: READY },
    ],
  },
  slash: {
    ms: swingMs(720),
    loop: false,
    then: "ready",
    blendIn: 80,
    // A short draw (a crit's coil comes from windup), the cut whipped through, an overshoot across the
    // body that springs back a little, then the recovery to ready.
    keys: [
      { t: 0, pose: READY },
      {
        t: 0.15,
        ease: "out",
        pose: { ...READY, spine: [-0.12, 0, 0], chest: [-0.05, 0.55, 0], armR: [-2.7, 0, -0.35], foreR: [-0.5, 0, 0], handR: [0.4, 0, 0], armL: [-0.5, 0, 0.5] },
      },
      {
        t: 0.35,
        ease: "in",
        pose: {
          ...READY,
          ...LUNGE_LEGS,
          root: [0, 0, 0.6],
          spine: [0.35, 0, 0],
          chest: [0.1, -0.55, 0],
          armR: [-0.75, 0, -0.15],
          foreR: [-0.2, 0, 0],
          handR: [0.25, 0, 0],
          armL: [-0.1, 0, 0.6],
        },
      },
      {
        t: 0.47,
        ease: "out",
        pose: { ...READY, ...LUNGE_LEGS, root: [0, 0, 0.62], spine: [0.4, 0, 0], chest: [0.12, -0.98, 0], head: [0.02, 0.2, 0], armR: [-0.22, 0, 0.72], foreR: [-0.1, 0, 0], handR: [0, 0, 0] },
      },
      {
        t: 0.62,
        pose: { ...READY, ...LUNGE_LEGS, root: [0, 0, 0.55], spine: [0.3, 0, 0], chest: [0.1, -0.8, 0], armR: [-0.35, 0, 0.45], foreR: [-0.15, 0, 0], handR: [0.1, 0, 0] },
      },
      { t: 1, pose: READY },
    ],
  },
  heavy: {
    ms: swingMs(900),
    loop: false,
    then: "ready",
    blendIn: 90,
    keys: [
      { t: 0, pose: READY_GRIP },
      {
        t: 0.17,
        ease: "out",
        pose: { ...READY_LOW, twoHand: 1, spine: [-0.3, 0, 0], chest: [-0.15, 0.2, 0], armR: [-2.9, 0, -0.15], foreR: [-0.45, 0, 0], armL: [-2.8, 0, 0.2], foreL: [-0.6, 0, 0] },
      },
      {
        t: 0.29,
        ease: "in",
        pose: {
          ...READY_LOW,
          twoHand: 1,
          ...LUNGE_LEGS,
          root: [0, 0, 0.5],
          spine: [0.6, 0, 0],
          chest: [0.2, -0.1, 0],
          armR: [-0.6, 0, -0.05],
          foreR: [-0.15, 0, 0],
          armL: [-0.55, 0, 0.25],
          foreL: [-0.4, 0, 0],
        },
      },
      {
        // The overshoot: the weight carries on through, the head goes down and the weapon sinks past
        // the contact line, then the body pulls back up out of it.
        t: 0.38,
        ease: "out",
        pose: { ...READY_LOW, twoHand: 1, ...LUNGE_LEGS, root: [0, 0, 0.58], spine: [0.74, 0, 0], chest: [0.26, -0.14, 0], head: [0.2, 0, 0], armR: [-0.38, 0, -0.05], foreR: [-0.08, 0, 0], armL: [-0.34, 0, 0.25], foreL: [-0.3, 0, 0] },
      },
      {
        t: 0.56,
        pose: { ...READY_LOW, twoHand: 1, ...LUNGE_LEGS, root: [0, 0, 0.5], spine: [0.55, 0, 0], armR: [-0.55, 0, -0.05], foreR: [-0.1, 0, 0], armL: [-0.5, 0, 0.25], foreL: [-0.35, 0, 0] },
      },
      { t: 1, pose: READY_GRIP },
    ],
  },
  thrust: {
    ms: swingMs(650),
    loop: false,
    then: "ready",
    blendIn: 80,
    keys: [
      { t: 0, pose: READY_GRIP },
      { t: 0.15, ease: "out", pose: { ...READY_LOW, twoHand: 1, root: [0, 0, -0.1], chest: [0, 0.45, 0], armR: [-0.25, 0, -0.25], foreR: [-1.4, 0, 0], handR: [1.25, 0, 0] } },
      {
        t: 0.38,
        ease: "in",
        pose: { ...READY, twoHand: 1, ...LUNGE_LEGS, root: [0, 0, 0.75], spine: [0.25, 0, 0], chest: [0.05, -0.3, 0], armR: [-1.5, 0, -0.05], foreR: [-0.05, 0, 0], handR: [1.45, 0, 0], armL: [-0.2, 0, 0.5] },
      },
      // The overshoot: the point drives on past the contact, the back foot dragging after it, and the
      // shaft is drawn back to the held extension.
      { t: 0.46, ease: "out", pose: { ...READY, twoHand: 1, ...LUNGE_LEGS, root: [0, 0, 0.84], spine: [0.33, 0, 0], chest: [0.06, -0.4, 0], armR: [-1.56, 0, -0.04], foreR: [0, 0, 0], handR: [1.5, 0, 0], armL: [-0.15, 0, 0.5] } },
      { t: 0.6, pose: { ...READY, twoHand: 1, ...LUNGE_LEGS, root: [0, 0, 0.7], spine: [0.25, 0, 0], chest: [0.05, -0.3, 0], armR: [-1.45, 0, -0.05], foreR: [-0.1, 0, 0], handR: [1.4, 0, 0] } },
      { t: 1, pose: READY_GRIP },
    ],
  },
  stab: {
    ms: swingMs(520),
    loop: false,
    then: "ready",
    blendIn: 70,
    keys: [
      { t: 0, pose: READY },
      { t: 0.2, ease: "out", pose: { ...READY_LOW, chest: [0, 0.35, 0], armR: [-0.35, 0, -0.2], foreR: [-1.7, 0, 0], handR: [1.6, 0, 0] } },
      { t: 0.46, ease: "in", pose: { ...READY, ...LUNGE_LEGS, root: [0, 0, 0.65], spine: [0.3, 0, 0], chest: [0.05, -0.35, 0], armR: [-1.4, 0, -0.05], foreR: [-0.1, 0, 0], handR: [1.45, 0, 0] } },
      // The overshoot: the blade punches on in, then the wrist twists it and pulls it back out.
      { t: 0.54, ease: "out", pose: { ...READY, ...LUNGE_LEGS, root: [0, 0, 0.73], spine: [0.38, 0, 0], chest: [0.06, -0.45, 0], armR: [-1.5, 0, -0.04], foreR: [0, 0, 0], handR: [1.5, 0, 0] } },
      { t: 0.65, pose: { ...READY, ...LUNGE_LEGS, root: [0, 0, 0.6], spine: [0.26, 0, 0], chest: [0.04, -0.3, 0], armR: [-1.3, 0, -0.08], foreR: [-0.3, 0, 0], handR: [1.3, 0, -0.5] } },
      { t: 1, pose: READY },
    ],
  },
  throw: {
    ms: 720,
    loop: false,
    then: "ready",
    blendIn: 80,
    hideProp: [0.22, 0.95],
    // The kunai leaves the hand at 160 ms and flies the rest of the impact.
    keys: [
      { t: 0, pose: READY },
      { t: 0.12, ease: "out", pose: { ...READY, spine: [-0.1, 0, 0], chest: [-0.05, 0.6, 0], armR: [-2.6, 0, -0.45], foreR: [-1.2, 0, 0], armL: [-1.2, 0, 0.3], foreL: [-0.3, 0, 0] } },
      { t: 0.22, ease: "in", pose: { ...READY, ...LUNGE_LEGS, root: [0, 0, 0.3], spine: [0.3, 0, 0], chest: [0.05, -0.5, 0], armR: [-1.25, 0, -0.1], foreR: [-0.1, 0, 0], armL: [-0.2, 0, 0.4] } },
      { t: 0.45, pose: { ...READY, ...LUNGE_LEGS, root: [0, 0, 0.3], spine: [0.35, 0, 0], chest: [0.05, -0.6, 0], armR: [-0.45, 0, 0.35], foreR: [-0.1, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  shoot: {
    ms: 900,
    loop: false,
    then: "ready",
    blendIn: 60,
    // A snap draw: the shot looses at 150 ms so the arrow flies the rest of the impact.
    keys: [
      { t: 0, pose: READY },
      { t: 0.1, ease: "out", pose: { ...READY, chest: [0, 0.5, 0], head: [0, -0.45, 0], armL: [-1.5, 0, 0.05], foreL: [-0.05, 0, 0], handL: [0, 0, 0], armR: [-1.45, 0, 0.3], foreR: [-0.5, 0, 0] } },
      { t: 0.16, pose: { ...READY, chest: [0, 0.65, 0], head: [0, -0.55, 0], armL: [-1.55, 0, 0.05], foreL: [0, 0, 0], armR: [-1.3, 0, 0.7], foreR: [-2.1, 0, 0] } },
      { t: 0.19, ease: "in", pose: { ...READY, chest: [0, 0.65, 0], head: [0, -0.55, 0], armL: [-1.55, 0, 0.05], foreL: [0, 0, 0], armR: [-1.0, 0, -0.1], foreR: [-1.0, 0, 0] } },
      { t: 0.55, pose: { ...READY, chest: [0, 0.6, 0], head: [0, -0.5, 0], armL: [-1.5, 0, 0.05], foreL: [0, 0, 0], armR: [-0.9, 0, -0.15], foreR: [-0.9, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  guard: {
    ms: 420,
    loop: false,
    then: null,
    blendIn: 90,
    keys: [
      { t: 0, pose: READY },
      { t: 1, ease: "back", pose: GUARD },
    ],
  },
  brace: {
    ms: 520,
    loop: false,
    then: null,
    blendIn: 90,
    keys: [
      { t: 0, pose: READY },
      {
        t: 1,
        ease: "back",
        pose: {
          hips: [0, 0.1, 0],
          spine: [0.3, 0, 0],
          chest: [0.12, 0, 0],
          head: [-0.1, 0, 0],
          armL: [-1.2, 0, -0.35],
          foreL: [-1.3, 0, 0],
          armR: [-1.2, 0, 0.35],
          foreR: [-1.3, 0, 0],
          legL: [-0.6, 0, 0.32],
          shinL: [0.95, 0, 0],
          legR: [0.1, 0, -0.32],
          shinR: [0.8, 0, 0],
          ground: 1,
        },
      },
    ],
  },
  drink: {
    ms: 1150,
    loop: false,
    then: "ready",
    blendIn: 140,
    keys: [
      { t: 0, pose: READY },
      { t: 0.3, ease: "out", pose: { ...IDLE, armR: [-0.7, 0, 0.12], foreR: [-2.2, 0, 0], handR: [0.2, 0, 0] } },
      { t: 0.55, pose: { ...IDLE, head: [-0.35, 0, 0], chest: [-0.08, 0, 0], armR: [-0.9, 0, 0.18], foreR: [-2.4, 0, 0], handR: [-0.6, 0, 0] } },
      { t: 0.75, pose: { ...IDLE, head: [-0.3, 0, 0], armR: [-0.85, 0, 0.18], foreR: [-2.35, 0, 0], handR: [-0.5, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  eat: {
    ms: 1050,
    loop: false,
    then: "ready",
    blendIn: 140,
    keys: [
      { t: 0, pose: READY },
      { t: 0.25, ease: "out", pose: { ...IDLE, head: [0.1, 0, 0], armR: [-0.75, 0, 0.15], foreR: [-2.2, 0, 0], handR: [0.1, 0, 0] } },
      { t: 0.4, pose: { ...IDLE, head: [0.2, 0, 0], armR: [-0.6, 0, 0.12], foreR: [-1.9, 0, 0], handR: [0.1, 0, 0] } },
      { t: 0.55, pose: { ...IDLE, head: [0.1, 0, 0], armR: [-0.75, 0, 0.15], foreR: [-2.2, 0, 0], handR: [0.1, 0, 0] } },
      { t: 0.7, pose: { ...IDLE, head: [0.2, 0, 0], armR: [-0.6, 0, 0.12], foreR: [-1.9, 0, 0], handR: [0.1, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  cast: {
    ms: 950,
    loop: false,
    then: "ready",
    blendIn: 120,
    keys: [
      { t: 0, pose: READY },
      { t: 0.3, ease: "out", pose: { ...IDLE, chest: [-0.15, 0, 0], head: [-0.2, 0, 0], armR: [-1.65, 0, -0.1], foreR: [-0.55, 0, 0], handR: [0.2, 0, 0], armL: [-1.3, 0, 0.25], foreL: [-0.9, 0, 0] } },
      { t: 0.7, pose: { ...IDLE, chest: [-0.2, 0, 0], head: [-0.25, 0, 0], armR: [-1.85, 0, -0.15], foreR: [-0.4, 0, 0], handR: [0.2, 0, 0], armL: [-1.4, 0, 0.3], foreL: [-0.85, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  dice: {
    ms: 900,
    loop: false,
    then: "ready",
    blendIn: 100,
    hideProp: [0.5, 0.95],
    keys: [
      { t: 0, pose: READY },
      { t: 0.3, ease: "out", pose: { ...READY_LOW, spine: [0.3, 0, 0], armR: [0.65, 0, -0.15], foreR: [-0.4, 0, 0], handR: [0.3, 0, 0] } },
      { t: 0.5, ease: "in", pose: { ...READY, spine: [0.15, 0, 0], armR: [-1.35, 0, -0.05], foreR: [-0.15, 0, 0], handR: [-0.2, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  "hit-light": {
    ms: 400,
    loop: false,
    then: "ready",
    blendIn: 40,
    flash: true,
    keys: [
      { t: 0, pose: READY },
      { t: 0.22, ease: "out", pose: { ...READY, root: [0, 0, -0.15], spine: [-0.15, 0, 0], chest: [-0.3, 0.15, 0], head: [-0.35, 0.1, 0], armL: [-0.2, 0, 0.5], armR: [-0.2, 0, -0.45] } },
      { t: 1, pose: READY },
    ],
  },
  "hit-heavy": {
    ms: 700,
    loop: false,
    then: "ready",
    blendIn: 40,
    flash: true,
    keys: [
      { t: 0, pose: READY },
      {
        t: 0.18,
        ease: "out",
        pose: {
          ...READY,
          root: [0, 0, -0.5],
          spine: [-0.45, 0, 0],
          chest: [-0.3, 0.25, 0],
          // The head tucks against the arch and turns back from the chest, so the face stays on the
          // close-up camera (see CRIT_AIR).
          head: [0.35, -0.15, 0],
          armL: [-0.7, 0, 0.8],
          foreL: [-0.4, 0, 0],
          armR: [-0.6, 0, -0.75],
          foreR: [-0.4, 0, 0],
          legL: [-0.1, 0, 0.12],
          shinL: [0.2, 0, 0],
          legR: [0.55, 0, -0.12],
          shinR: [0.4, 0, 0],
        },
      },
      { t: 0.6, pose: { ...READY_LOW, root: [0, 0, -0.45], spine: [0.35, 0, 0], head: [0.2, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  stagger: {
    ms: 1000,
    loop: false,
    then: "ready",
    blendIn: 60,
    flash: true,
    keys: [
      { t: 0, pose: READY },
      { t: 0.15, ease: "out", pose: { ...IDLE, root: [0, 0, -0.3], spine: [-0.3, 0, 0], head: [-0.3, 0, 0], armL: [-0.4, 0, 0.9], armR: [-0.4, 0, -0.9] } },
      { t: 0.35, pose: { ...IDLE, root: [0.15, 0, -0.35], hips: [0, 0, 0.18], spine: [0.1, 0, 0.15], head: [0.2, 0, 0.2], armL: [-0.2, 0, 0.7], armR: [-0.2, 0, -0.4] } },
      { t: 0.55, pose: { ...IDLE, root: [-0.12, 0, -0.35], hips: [0, 0, -0.15], spine: [0.15, 0, -0.12], head: [0.2, 0, -0.15], armL: [-0.2, 0, 0.4], armR: [-0.2, 0, -0.7] } },
      { t: 0.8, pose: { ...READY_LOW, root: [0, 0, -0.3], spine: [0.3, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  ko: {
    ms: 1100,
    loop: false,
    then: null,
    blendIn: 50,
    flash: true,
    // The blow lifts the fighter onto their toes and arches them back, arms thrown up; a hang at the
    // top, then the heavy fall flat on the back, a bounce off the deck (limbs and head jolted up) and a
    // smaller second one, and they lie still for the rest of the finale.
    keys: [
      { t: 0, pose: { ...READY, ground: 0 } },
      { t: 0.1, ease: "out", pose: { ...IDLE, root: [0, 0.1, -0.22], spine: [-0.5, 0, 0.06], chest: [-0.25, 0.2, 0], head: [-0.6, 0.15, 0], armL: [-1.7, 0, 1.15], foreL: [-0.2, 0, 0], armR: [-1.6, 0, -1.15], foreR: [-0.25, 0, 0], legL: [-0.45, 0, 0.1], shinL: [0.55, 0, 0], legR: [0.2, 0, -0.08], shinR: [0.25, 0, 0], ground: 0 } },
      { t: 0.2, pose: { ...IDLE, root: [0, 0.12, -0.34], spine: [-0.58, 0, 0.08], chest: [-0.28, 0.24, 0], head: [-0.66, 0.2, 0], armL: [-1.85, 0, 1.2], foreL: [-0.2, 0, 0], armR: [-1.75, 0, -1.2], foreR: [-0.25, 0, 0], legL: [-0.5, 0, 0.1], shinL: [0.6, 0, 0], legR: [0.22, 0, -0.08], shinR: [0.3, 0, 0], ground: 0 } },
      {
        t: 0.44,
        ease: "in",
        pose: { ...IDLE, root: [0, -0.42, -0.72], hips: [-0.95, 0, 0.04], spine: [-0.25, 0, 0], head: [-0.25, 0, 0], armL: [-1.4, 0, 1.15], armR: [-1.4, 0, -1.15], legL: [-0.85, 0, 0.12], shinL: [0.55, 0, 0], legR: [-0.55, 0, -0.1], shinR: [0.4, 0, 0], ground: 0 },
      },
      // The landing squashes a little under LYING's height; the bounce lifts the hips and jolts the
      // head and legs up.
      { t: 0.56, ease: "in", pose: { ...LYING, root: [0, -0.78, -0.88] } },
      { t: 0.66, ease: "out", pose: { ...LYING, root: [0, -0.64, -0.92], hips: [-1.38, 0.1, 0.05], head: [0.05, 0.3, 0], armL: [-0.55, 0, 1.15], armR: [-0.65, 0, -1.05], legL: [-0.5, 0, 0.15], shinL: [0.55, 0, 0], legR: [-0.3, 0, -0.1], shinR: [0.3, 0, 0] } },
      { t: 0.76, ease: "in", pose: { ...LYING, root: [0, -0.76, -0.94] } },
      { t: 0.84, ease: "out", pose: { ...LYING, root: [0, -0.71, -0.95], head: [0.18, 0.36, 0] } },
      { t: 1, ease: "inOut", pose: LYING },
    ],
  },
  getup: {
    ms: 950,
    loop: false,
    then: "ready",
    blendIn: 120,
    keys: [
      { t: 0, pose: LYING },
      { t: 0.35, ease: "out", pose: { ...LYING, root: [0, -0.62, -0.7], hips: [-0.5, 0, 0], spine: [0.3, 0, 0], head: [0.2, 0, 0], armL: [0.3, 0, 0.3], armR: [0.3, 0, -0.3], legL: [-1.6, 0, 0.1], shinL: [2.0, 0, 0], legR: [-1.2, 0, -0.1], shinR: [1.6, 0, 0] } },
      { t: 0.7, pose: { ...KNEEL, root: [0, 0, -0.3], spine: [0.25, 0, 0], head: [0, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  victory: {
    ms: 1800,
    loop: false,
    then: null,
    blendIn: 200,
    // A dip to gather, the weapon flung up overhead (overshooting), a twirl of the wrist, a sweeping arc
    // down and out to the side as the feet step wide, then up again into the held pose (TRIUMPH), which
    // stays for the rest of the verdict. Nothing moves in the last 40 % but a breath.
    keys: [
      { t: 0, pose: READY },
      { t: 0.1, ease: "out", pose: { ...READY_LOW, spine: [0.32, 0, 0], chest: [0.12, 0.2, 0], head: [0.1, -0.1, 0], armR: [0.45, 0, -0.3], foreR: [-0.7, 0, 0], handR: [0.3, 0, 0], armL: [-0.6, 0, 0.4], foreL: [-1.0, 0, 0] } },
      { t: 0.22, ease: "back", pose: { ...IDLE, spine: [-0.1, 0, 0], chest: [-0.24, 0.2, 0], head: [-0.32, 0.15, 0], armR: [-3.05, 0, -0.25], foreR: [-0.08, 0, 0], handR: [0.5, 0, 0], armL: [0.3, 0, 0.85], foreL: [-0.4, 0, 0] } },
      { t: 0.32, ease: "linear", pose: { ...IDLE, spine: [-0.1, 0, 0], chest: [-0.22, 0.1, 0], head: [-0.3, 0.1, 0], armR: [-2.8, 0, -0.55], foreR: [-0.15, 0, 0], handR: [0.5, 0, -1.4], armL: [0.3, 0, 0.85], foreL: [-0.4, 0, 0] } },
      { t: 0.44, ease: "out", pose: { ...WIDE, spine: [0.05, 0, 0], chest: [-0.1, -0.35, 0], head: [-0.05, 0.3, 0], armR: [-1.05, 0, -1.25], foreR: [-0.15, 0, 0], handR: [0.9, 0, 0], armL: [0.2, 0, 0.6], foreL: [-1.2, 0, 0] } },
      { t: 0.53, ease: "in", pose: { ...WIDE, spine: [0.12, 0, 0], chest: [0, -0.2, 0], head: [0.05, 0.2, 0], armR: [-1.9, 0, -0.7], foreR: [-0.6, 0, 0], handR: [0.6, 0, 0], armL: [0.5, 0, 0.4], foreL: [-1.7, 0, 0] } },
      { t: 0.6, ease: "back", pose: TRIUMPH },
      { t: 0.8, pose: { ...TRIUMPH, chest: [-0.27, -0.12, 0] } },
      { t: 1, pose: TRIUMPH },
    ],
  },
  defeat: {
    ms: 1300,
    loop: false,
    then: null,
    blendIn: 200,
    // The shoulders give first and the head drops, the knees buckle, the back knee hits the deck with
    // the body pitched past the kneel, and the weapon hand slaps flat on the ground to catch it. Held.
    keys: [
      { t: 0, pose: READY },
      { t: 0.2, ease: "out", pose: { ...IDLE, spine: [0.3, 0, 0], chest: [0.2, 0, 0], head: [0.5, 0, 0], armL: [0.05, 0, 0.1], foreL: [-0.2, 0, 0], armR: [0.05, 0, -0.1], foreR: [-0.2, 0, 0], legL: [-0.3, 0, 0.08], shinL: [0.45, 0, 0], legR: [0.15, 0, -0.06], shinR: [0.4, 0, 0] } },
      { t: 0.42, ease: "in", pose: { ...DEFEAT_KNEEL, hips: [0.15, 0, 0], spine: [0.4, 0, 0], head: [0.5, 0, 0], armR: [-0.35, 0, -0.15], foreR: [-0.3, 0, 0], legL: [-1.3, 0, 0.12], shinL: [1.0, 0, 0], legR: [0.15, 0, -0.08], shinR: [0.9, 0, 0] } },
      { t: 0.52, ease: "out", pose: { ...DEFEAT_KNEEL, hips: [0.42, 0, 0], spine: [0.62, 0, 0], head: [0.7, 0, 0] } },
      { t: 0.66, ease: "inOut", pose: DEFEAT_KNEEL },
      { t: 1, pose: { ...DEFEAT_KNEEL, head: [0.64, 0, 0] } },
    ],
  },
  crossbow: {
    ms: XBOW_MS,
    loop: false,
    then: "ready",
    blendIn: 60,
    // Up to the shoulder by 60 ms, then a held aim, leaning into the sight, until the bolt leaves at
    // BOLT_RELEASE (fx/spec.ts, 330 ms): about 270 ms of stillness, so the shot reads as sighted. The
    // kick follows 25 ms later and throws the muzzle up (about 25 degrees: steeper read as aiming at
    // the sky) and the shoulders back; the aim comes back down before the bow returns to ready.
    keys: [
      { t: 0, pose: READY_GRIP },
      { t: 60 / XBOW_MS, ease: "out", pose: { ...XBOW_AIM, spine: [0.2, 0, 0] } },
      { t: 130 / XBOW_MS, pose: XBOW_AIM },
      { t: BOLT_RELEASE / XBOW_MS, ease: "inOut", pose: { ...XBOW_AIM, spine: [0.15, 0, 0], head: [0.24, 0.2, -0.1] } },
      {
        t: (BOLT_RELEASE + XBOW_KICK_MS) / XBOW_MS,
        ease: "out",
        pose: { ...XBOW_AIM, root: [0, 0, -0.1], spine: [-0.06, 0, 0], chest: [-0.08, 0.5, 0], head: [-0.08, 0.2, -0.05], armL: [-1.72, 0, -0.22], handL: [0.75, 0, 0] },
      },
      { t: 0.55, pose: { ...XBOW_AIM, root: [0, 0, -0.08], spine: [0.08, 0, 0] } },
      { t: 0.72, pose: XBOW_AIM },
      { t: 1, pose: READY_GRIP },
    ],
  },
  "hit-crit": {
    ms: 1300,
    loop: false,
    then: "ready",
    blendIn: 30,
    flash: true,
    // Bigger than hit-heavy: the blow lifts the fighter off the deck (ground 0, so the hips can rise)
    // and spins them away from it (the hips turn CRIT_SPIN), arched back with the arms flung wide; a
    // near-still hang at the top (the crit's slow motion plays over it), then the feet land (fx/spec.ts
    // CRIT_SKID_MS: the crit's skid dust) and slide back to CRIT_SLIDE while the spin unwinds, the body
    // folds over its knees, then stands to ready.
    keys: [
      { t: 0, pose: READY },
      { t: 0.08, ease: "out", pose: { ...CRIT_AIR, root: [0, 0.15, -0.4 * CRIT_SLIDE] } },
      { t: 0.17, ease: "linear", pose: { ...CRIT_AIR, root: [0, 0.17, -0.5 * CRIT_SLIDE], hips: [0, 0.28 - CRIT_SPIN * 1.08, 0], spine: [-0.72, 0, 0.12], head: [0.75, 0, 0.14] } },
      {
        t: 0.24,
        ease: "in",
        pose: { ...READY_LOW, root: [0, 0, -0.7 * CRIT_SLIDE], hips: [0, 0.28 - CRIT_SPIN * 0.8, 0], spine: [-0.15, 0, 0], chest: [-0.15, 0.2, 0], head: [-0.25, 0.15, 0], armL: [-0.6, 0, 1.0], armR: [-0.4, 0, -1.1], legL: [-0.6, 0, 0.3], shinL: [0.7, 0, 0], legR: [0.35, 0, -0.3], shinR: [0.6, 0, 0] },
      },
      {
        t: 0.42,
        ease: "out",
        pose: { ...READY_LOW, root: [0, 0, -CRIT_SLIDE], hips: [0, 0.28 - CRIT_SPIN * 0.3, 0], spine: [0.55, 0, 0], chest: [0.2, 0.1, 0], head: [0.35, 0, 0], armL: [-0.7, 0, 0.45], foreL: [-0.6, 0, 0], armR: [-0.5, 0, -0.35], foreR: [-0.7, 0, 0], legL: [-0.7, 0, 0.3], shinL: [0.95, 0, 0], legR: [0.4, 0, -0.3], shinR: [0.85, 0, 0] },
      },
      { t: 0.62, pose: { ...READY_LOW, root: [0, 0, -0.94 * CRIT_SLIDE], spine: [0.4, 0, 0], head: [0.1, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  charge: {
    ms: 1000,
    loop: false,
    then: "ready",
    blendIn: 90,
    // Feet planted wide, fists pulled to the hips while the body sinks and strains, then the release:
    // up tall, chest open, arms flung to a V that overshoots and settles.
    keys: [
      { t: 0, pose: READY },
      { t: 0.18, ease: "out", pose: CHARGE_GATHER },
      { t: 0.34, pose: { ...CHARGE_GATHER, spine: [0.28, 0, 0], chest: [0.14, 0.05, 0], head: [-0.08, 0, 0] } },
      { t: 0.44, pose: { ...CHARGE_GATHER, spine: [0.3, 0, 0], chest: [0.16, -0.05, 0] } },
      {
        t: 0.54,
        ease: "back",
        pose: { ...WIDE, spine: [-0.12, 0, 0], chest: [-0.28, 0, 0], head: [-0.38, 0, 0], armL: [-2.55, 0, 0.7], foreL: [-0.15, 0, 0], handL: [0, 0, 0.4], armR: [-2.55, 0, -0.7], foreR: [-0.15, 0, 0], handR: [0, 0, -0.4] },
      },
      { t: 0.78, pose: { ...WIDE, spine: [-0.08, 0, 0], chest: [-0.22, 0, 0], head: [-0.3, 0, 0], armL: [-2.45, 0, 0.75], foreL: [-0.2, 0, 0], armR: [-2.45, 0, -0.75], foreR: [-0.2, 0, 0] } },
      { t: 1, pose: READY },
    ],
  },
  "guard-break": {
    ms: 900,
    loop: false,
    then: "ready",
    blendIn: 30,
    flash: true,
    // From the guard, the shield arm is knocked wide and back, the chest twists open with it and the
    // fighter stumbles a step before raising the guard again.
    keys: [
      { t: 0, pose: GUARD },
      {
        t: 0.14,
        ease: "out",
        pose: {
          ...READY_LOW,
          root: [0, 0, -0.35],
          spine: [-0.25, 0, -0.1],
          chest: [-0.2, 0.6, 0.05],
          head: [-0.3, -0.4, 0],
          armL: [-0.5, 0, 1.55],
          foreL: [-0.25, 0, 0],
          handL: [0, 0, 0.6],
          armR: [-0.7, 0, -0.6],
          foreR: [-0.8, 0, 0],
          legR: [0.55, 0, -0.12],
          shinR: [0.4, 0, 0],
        },
      },
      { t: 0.4, pose: { ...READY_LOW, root: [0, 0, -0.42], spine: [0.3, 0, 0], chest: [0, 0.35, 0], head: [0.1, -0.1, 0], armL: [-0.3, 0, 1.0], foreL: [-0.4, 0, 0], armR: [-0.5, 0, -0.4] } },
      { t: 0.7, ease: "out", pose: { ...GUARD, root: [0, 0, -0.3] } },
      { t: 1, pose: READY },
    ],
  },
  "mie-glare": mie(1500, {
    wind: { ...READY, ...LIFT_L, spine: [-0.1, 0, 0], chest: [0, 0.45, 0], head: [0, -0.3, 0], armR: [-0.7, 0, -0.35], foreR: [-1.4, 0, 0], armL: [-0.4, 0, 0.4], foreL: [-1.4, 0, 0] },
    held: {
      ...WIDE,
      spine: [0.06, 0, 0],
      chest: [-0.12, -0.15, 0.06],
      head: [0.08, 0.38, -0.25],
      armR: [-0.2, 0, -1.45],
      foreR: [-0.12, 0, 0],
      handR: [0, 0, -0.9],
      armL: [0.25, 0, 0.55],
      foreL: [-1.75, 0, 0],
    },
    away: [0.1, -0.3, 0.12],
  }),
  // The folded fan grows into the right hand on the wind-up (fan 1) and snaps open on the stamp (fan 2).
  "mie-fan": mie(1600, {
    wind: { ...READY_LOW, ...LIFT_L, fan: 1, chest: [0.1, -0.35, 0], head: [0.2, 0.25, 0], armR: [0.35, 0, -0.55], foreR: [-0.5, 0, 0], armL: [-0.5, 0, 0.3], foreL: [-1.3, 0, 0] },
    held: {
      fan: 2,
      hips: [0, -0.3, 0],
      spine: [0.02, 0, 0.08],
      chest: [-0.15, 0.35, -0.1],
      head: [-0.25, -0.35, 0.2],
      armR: [-2.7, 0, -0.55],
      foreR: [-0.3, 0, 0],
      handR: [0.35, 0, -1.0],
      armL: [-0.55, 0, -0.25],
      foreL: [-1.6, 0, 0],
      legL: [-0.4, 0, -0.1],
      shinL: [0.65, 0, 0],
      legR: [0.15, 0, -0.18],
      shinR: [0.35, 0, 0],
    },
    away: [0.15, 0.3, 0],
  }),
  "mie-arms": mie(1400, {
    wind: { ...READY, ...LIFT_R, chest: [0.1, 0.3, 0], head: [0.15, 0, 0], armL: [-0.2, 0, 0.5], foreL: [-0.6, 0, 0], armR: [-0.2, 0, -0.5], foreR: [-0.6, 0, 0] },
    held: {
      ...WIDE,
      spine: [-0.08, 0, 0],
      chest: [-0.18, 0, 0],
      head: [-0.28, -0.05, -0.12],
      armL: [-0.42, -1.4, 0.1],
      foreL: [-1.85, 0, 0],
      armR: [-0.58, 1.4, -0.1],
      foreR: [-1.85, 0, 0],
    },
    away: [0.1, 0.5, 0],
  }),
  "mie-point": mie(1500, {
    wind: { ...READY, ...LIFT_L, root: [0, 0, -0.1], chest: [0, -0.5, 0], head: [0, 0.3, 0], armR: [-0.85, 0, -0.5], foreR: [-1.7, 0, 0], armL: [-0.5, 0, 0.3], foreL: [-1.0, 0, 0] },
    held: {
      ...READY,
      ...LUNGE_LEGS,
      root: [0, 0, 0.2],
      spine: [0.15, 0, 0],
      chest: [0, 0.38, 0],
      head: [-0.05, -0.32, 0],
      armR: [-1.6, 0, 0.1],
      foreR: [0, 0, 0],
      handR: [-0.1, 0, 0],
      armL: [0.9, 0, 0.5],
      foreL: [-0.2, 0, 0],
    },
    away: [0.1, 0.3, 0],
  }),
  "mie-stamp": {
    ms: 1600,
    loop: false,
    then: "ready",
    blendIn: 90,
    // A wrestler's stamp: the right leg swings high to the side, holds at the top, drives down into a
    // deep squat with the hands on the knees, and the head snaps up to glare.
    keys: [
      { t: 0, pose: READY },
      { t: 0.1, ease: "out", pose: { ...STAMP_SQUAT, ...STAMP_LIFT, spine: [0.15, 0, -0.2], head: [0, 0, 0.15] } },
      { t: 0.2, pose: { ...STAMP_SQUAT, ...STAMP_LIFT, legR: [-1.05, 0, -1.1], spine: [0.1, 0, -0.28], head: [-0.05, 0, 0.2] } },
      { t: 0.26, ease: "in", pose: { ...STAMP_SQUAT, head: [0.3, 0, 0] } },
      { t: 0.31, ease: "back", pose: STAMP_HELD },
      { t: 0.7, pose: STAMP_HELD },
      { t: 1, pose: READY },
    ],
  },
  "mie-lion": {
    ms: 1800,
    loop: false,
    then: "ready",
    blendIn: 90,
    // The lion's mane toss (renjishi): bent low, the head and torso swing one full circle, forward,
    // to the left, back, to the right, and the head is thrown up and back into the freeze.
    keys: [
      { t: 0, pose: READY },
      { t: 0.1, ease: "out", pose: { ...LION, spine: [0.55, 0, 0], chest: [0.3, 0, 0], head: [0.45, 0, 0] } },
      { t: 0.2, ease: "linear", pose: { ...LION, spine: [0.25, 0, -0.42], chest: [0.1, 0, -0.3], head: [0.15, 0, -0.5] } },
      { t: 0.3, ease: "linear", pose: { ...LION, spine: [-0.3, 0, 0], chest: [-0.3, 0, 0], head: [-0.55, 0, 0] } },
      { t: 0.4, ease: "linear", pose: { ...LION, spine: [0.25, 0, 0.42], chest: [0.1, 0, 0.3], head: [0.15, 0, 0.5] } },
      { t: 0.5, ease: "linear", pose: { ...LION, spine: [0.55, 0, 0], chest: [0.3, 0, 0], head: [0.5, 0, 0] } },
      { t: 0.58, ease: "back", pose: LION_HELD },
      { t: 0.82, pose: LION_HELD },
      { t: 1, pose: READY },
    ],
  },
  windup: {
    ms: TIMELINE_MS.windup,
    loop: false,
    // Held on the coil: the director plays the swing at the end (engine TIMELINE_MS.windup), and that
    // swing's own blend takes the coil over.
    then: null,
    blendIn: 60,
    // A fast draw into the coil (ease out, so it lands with weight), a slow creep deeper, then the
    // shake of power held back through the director's slow-motion hold.
    keys: [
      { t: 0, pose: READY },
      { t: 0.36, ease: "out", pose: COIL },
      { t: 0.6, pose: COIL_DEEP },
      ...shakes(0.6, COIL_SHAKES, COIL_DEEP, COIL_SHAKE),
    ],
  },
  intro: {
    ms: 2000,
    loop: false,
    then: "ready",
    blendIn: 120,
    // A stride in from behind the mark, a shoulder roll as the weapon comes up, the weapon whirled
    // over the head and swept out wide, the feet stamped apart with the head still turned away, and
    // the head snapping round into the held mie (INTRO_MIE) for the last 40 %.
    keys: [
      { t: 0, pose: { ...STEP_A, root: [0, 0, -0.55] } },
      { t: 0.14, ease: "linear", pose: { ...STEP_B, root: [0, 0, -0.3], chest: [0.04, 0, 0.08] } },
      { t: 0.26, ease: "out", pose: { ...READY, root: [0, 0, -0.08], chest: [-0.12, -0.1, -0.16], head: [0.12, 0.1, 0.1], armR: [-1.9, 0, -0.25], foreR: [-0.6, 0, 0], handR: [0.4, 0, 0] } },
      { t: 0.35, ease: "linear", pose: { ...READY, root: [0, 0, -0.04], chest: [-0.18, -0.25, 0.14], head: [0, -0.1, -0.08], armR: [-3.0, 0, -0.55], foreR: [-0.2, 0, 0], handR: [0.2, 0, -1.2] } },
      { t: 0.44, ease: "linear", pose: { ...READY, root: [0, 0, 0], chest: [-0.08, -0.45, 0.04], head: [0, 0.25, 0], armR: [-1.25, 0, -1.35], foreR: [-0.15, 0, 0], handR: [1.0, 0, 0], armL: [-0.9, 0, 0.6], foreL: [-0.6, 0, 0] } },
      { t: 0.53, ease: "in", pose: { ...INTRO_MIE, chest: [-0.06, -0.2, 0], head: [0.1, -0.5, 0.1], armR: [-2.25, 0, -0.65], foreR: [-0.7, 0, 0], armL: [-1.1, 0, 0.45], foreL: [-0.5, 0, 0] } },
      { t: 0.6, ease: "back", pose: INTRO_MIE },
      { t: 1, pose: INTRO_MIE },
    ],
  },
};

export const ANIMS = Object.keys(CLIPS) as Anim[];

/** The clip behind each Fan pose (engine/content/cosmetics.ts EMOTES, kind "pose"). */
export const EMOTE_ANIM: Readonly<Record<string, Anim>> = {
  "pose-glare": "mie-glare",
  "pose-fan": "mie-fan",
  "pose-arms": "mie-arms",
  "pose-point": "mie-point",
  "pose-stamp": "mie-stamp",
  "pose-lion": "mie-lion",
};

// ---- compile and sample ----------------------------------------------------------------------------

function compile(spec: PoseSpec): Pose {
  const out = newPose();
  const full: PoseSpec = { ...REST, ...spec };
  if (full.root) out.set(full.root, 0);
  for (const j of JOINTS) {
    const r = full[j];
    if (r) out.set(r, rotIndex(j));
  }
  out[GROUND_INDEX] = full.ground ?? 1;
  out[TWO_HAND_INDEX] = full.twoHand ?? 0;
  out[FAN_INDEX] = full.fan ?? 0;
  out[MANE_INDEX] = full.mane ?? 0;
  return out;
}

interface CompiledClip {
  spec: ClipSpec;
  t: Float32Array;
  poses: Pose[];
  eases: EaseName[];
}

const COMPILED: Record<Anim, CompiledClip> = Object.fromEntries(
  ANIMS.map((a) => {
    const spec = CLIPS[a];
    return [
      a,
      {
        spec,
        t: Float32Array.from(spec.keys.map((k) => k.t)),
        poses: spec.keys.map((k) => compile(k.pose)),
        eases: spec.keys.map((k) => k.ease ?? "inOut"),
      },
    ];
  }),
) as Record<Anim, CompiledClip>;

export function ease(name: EaseName, x: number): number {
  switch (name) {
    case "linear":
      return x;
    case "in":
      return x * x * x;
    case "out":
      return 1 - (1 - x) * (1 - x) * (1 - x);
    case "back": {
      // A small overshoot: a guard snaps up and settles.
      const c = 1.6;
      const y = x - 1;
      return 1 + (c + 1) * y * y * y + c * y * y;
    }
    default:
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
}

export function lerpPose(a: Pose, b: Pose, w: number, out: Pose): Pose {
  for (let i = 0; i < POSE_LENGTH; i++) out[i] = a[i] + (b[i] - a[i]) * w;
  return out;
}

/** Position 0-1 along a clip `ms` after it started. */
export function clipPhase(anim: Anim, ms: number): number {
  const { ms: d, loop } = CLIPS[anim];
  if (loop) return (((ms % d) + d) % d) / d;
  return Math.min(1, Math.max(0, ms / d));
}

/** The raw (ungrounded) pose `ms` into `anim`. */
export function sampleClip(anim: Anim, ms: number, out: Pose): Pose {
  const c = COMPILED[anim];
  const u = clipPhase(anim, ms);
  const n = c.t.length;
  if (n === 1) return out.set(c.poses[0]), out;
  // A loop runs past its last key back to its first.
  if (c.spec.loop && u >= c.t[n - 1]) {
    const span = 1 - c.t[n - 1];
    const x = span > 0 ? (u - c.t[n - 1]) / span : 1;
    return lerpPose(c.poses[n - 1], c.poses[0], ease("inOut", x), out);
  }
  let i = 0;
  while (i < n - 2 && u >= c.t[i + 1]) i++;
  if (u <= c.t[0]) return out.set(c.poses[0]), out;
  if (u >= c.t[n - 1]) return out.set(c.poses[n - 1]), out;
  const x = (u - c.t[i]) / Math.max(1e-6, c.t[i + 1] - c.t[i]);
  return lerpPose(c.poses[i], c.poses[i + 1], ease(c.eases[i + 1], x), out);
}

const THIGH = -BONE_OFFSET.shinL[1];
const SHIN = SHIN_LENGTH;
const LEG = THIGH + SHIN;

/** How far below the hip joint a foot hangs, given the hips' pitch and the leg's angles. */
function legDrop(pose: Pose, hipsX: number, leg: JointName, shin: JointName): number {
  const li = rotIndex(leg);
  const si = rotIndex(shin);
  const a = hipsX + pose[li];
  const cz = Math.cos(pose[li + 2]);
  return (THIGH * Math.cos(a) + SHIN * Math.cos(a + pose[si])) * cz;
}

/** Drop the hips (by the ground weight) so the lower foot rests on the deck. */
export function groundPose(pose: Pose): Pose {
  const w = pose[GROUND_INDEX];
  if (w <= 0) return pose;
  const hx = pose[rotIndex("hips")];
  const drop = Math.max(legDrop(pose, hx, "legL", "shinL"), legDrop(pose, hx, "legR", "shinR"));
  pose[1] += (drop - LEG) * w;
  return pose;
}

// ---- tracks: one per fighter, crossfading clips on the stage clock -----------------------------------

export interface Track {
  anim: Anim;
  /** Stage-clock ms the current clip started. */
  start: number;
  /** The clip being faded out, and when it started. */
  from: Anim;
  fromStart: number;
  /** When the crossfade into `anim` began. */
  blendAt: number;
}

export function newTrack(anim: Anim, now: number): Track {
  return { anim, start: now, from: anim, fromStart: now, blendAt: -Infinity };
}

/** Start `anim` at stage time `at`, fading out of whatever was playing then. */
export function playOn(track: Track, anim: Anim, at: number): void {
  advanceTrack(track, at);
  track.from = track.anim;
  track.fromStart = track.start;
  track.anim = anim;
  track.start = at;
  track.blendAt = at;
}

/** Hand a finished one-shot over to its `then` clip (as many as have ended by `now`). */
export function advanceTrack(track: Track, now: number): void {
  for (let guard = 0; guard < 8; guard++) {
    const spec = CLIPS[track.anim];
    if (spec.loop || spec.then === null || now < track.start + spec.ms) return;
    const end = track.start + spec.ms;
    track.from = track.anim;
    track.fromStart = track.start;
    track.anim = spec.then;
    track.start = end;
    track.blendAt = end;
  }
}

const scratchFrom = newPose();
const scratchTo = newPose();

/** The grounded pose of `track` at stage time `now`. */
export function evalTrack(track: Track, now: number, out: Pose): Pose {
  advanceTrack(track, now);
  sampleClip(track.anim, now - track.start, scratchTo);
  const blend = CLIPS[track.anim].blendIn;
  const w = blend > 0 ? (now - track.blendAt) / blend : 1;
  if (w >= 1 || (track.from === track.anim && track.fromStart === track.start)) {
    out.set(scratchTo);
  } else {
    sampleClip(track.from, now - track.fromStart, scratchFrom);
    lerpPose(scratchFrom, scratchTo, ease("inOut", Math.max(0, w)), out);
  }
  return groundPose(out);
}

/** Is the held prop hidden (it left the hand) at stage time `now`? */
export function propHidden(track: Track, now: number): boolean {
  const h = CLIPS[track.anim].hideProp;
  if (!h) return false;
  const u = clipPhase(track.anim, now - track.start);
  return u >= h[0] && u < h[1];
}

/**
 * Hit flash timing: full strength for FLASH_HOLD_MS, then an ease out to nothing at FLASH_END_MS.
 * A 140 ms linear fade was over before a phone at 30 fps drew more than two frames of it; holding
 * about three frames at full strength is what makes the struck fighter read.
 */
export const FLASH_HOLD_MS = 90;
export const FLASH_END_MS = 260;

/** 0-1: how strongly a fighter flashes after a hit. */
export function hitFlash(track: Track, now: number): number {
  if (!CLIPS[track.anim].flash) return 0;
  const age = now - track.start;
  if (age < 0 || age >= FLASH_END_MS) return 0;
  if (age <= FLASH_HOLD_MS) return 1;
  const u = 1 - (age - FLASH_HOLD_MS) / (FLASH_END_MS - FLASH_HOLD_MS);
  return u * u;
}

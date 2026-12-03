// The thrown die (PLAN 7.3: "a die tumble landing on the face the server rolled"). A `dice` cue
// throws one out of the roller's hand: it arcs onto the deck at their side, tumbles, and lands with
// the rolled face up exactly when the planner's tumble ends, stands up to show that face to the
// camera, holds, then pops away. Both fighters
// throw at once, in the wide shot, so each die reads as its thrower's. Loaded Dice throws two; its
// `kept` cues mark the better one and send the other away.
//
// The state and the pose are plain maths on the stage clock (so a hit-stop freezes the die mid-air
// and slow motion slows it), tested in node; `buildDie` makes the mesh, and runtime.ts draws one per
// live die.
import { BufferGeometry, CircleGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type Material } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Side } from "./contracts";
import { TIMELINE_MS } from "../../shared/engine/timeline";
import { deckY } from "./arena";
import { coatMaterial } from "./finish";
import { PIGMENT } from "./palette";
import { addOutline, sharedToon } from "./toon";

export type Vec3 = [number, number, number];

/** From the throw to the face settling up: the planner's tumble, so the die and the HUD agree. */
export const TUMBLE_MS = TIMELINE_MS.tumble;
/** How long a landed die stays: the planner's face hold, and a little into the blows. */
export const HOLD_MS = TIMELINE_MS.faceHold + 50;
/** The pop away at the end (or when Loaded Dice sets this one aside). */
export const FADE_MS = 200;
/** The kept die's little jump when Loaded Dice picks it. */
const KEEP_PULSE_MS = 300;
/** Edge length, meters. Toy-sized against the fighters, so it reads on a phone. */
export const DIE_SIZE = 0.2;
/** How high the throw arcs above the straight line from hand to deck, and the hop on landing. */
const ARC = 0.55;
const HOP = 0.07;
/** The share of the tumble spent in the main arc; the rest is the hop. */
const LAND_AT = 0.72;
/** Full turns of tumble, spent by the time the face is up. */
const SPIN = Math.PI * 5;
/**
 * Once it settles the die shows its face: over PRESENT_MS it rises PRESENT_LIFT m, grows to
 * PRESENT_SCALE and tips the rolled face PRESENT_TIP of the way from straight up to square to the
 * camera. The side view's camera stands low, so a face lying flat on the deck was seen edge-on
 * (owner, 2026-10-26: "its flat on the ground ... i cant see the top of the die").
 */
export const PRESENT_MS = 260;
export const PRESENT_LIFT = 0.24;
export const PRESENT_SCALE = 1.5;
const PRESENT_TIP = 0.8;

export interface DieState {
  side: Side;
  face: number;
  /** Stage ms the die leaves the hand. */
  at: number;
  /** Which of the roller's live dice this is (Loaded Dice lands its second beside the first). */
  slot: number;
  /** Null for a plain roll; Loaded Dice decides at `keptAt`. */
  kept: boolean | null;
  keptAt: number;
  /** Where it left the hand; the runtime fills it in on the first frame it sees the die. */
  from: Vec3 | null;
  /** A turn about the vertical, so two dice never land square to each other. */
  yaw: number;
}

export interface DieCue {
  side: Side;
  face: number;
  kept?: boolean;
}

/** When a die has gone. */
export function dieUntil(d: DieState): number {
  if (d.kept === false) return d.keptAt + FADE_MS;
  return Math.max(d.at + TUMBLE_MS, d.keptAt) + HOLD_MS + FADE_MS;
}

/**
 * Apply one `dice` cue at stage ms `at`. A cue without `kept` throws a die. A cue with `kept` marks
 * the roller's undecided die of that face, thrown earlier (Loaded Dice), holds a kept one still on
 * the deck, or throws a decided one if there is none (a Lucky Roll that was loaded).
 */
export function applyDieCue(dice: DieState[], cue: DieCue, at: number): void {
  if (cue.kept !== undefined) {
    const d = dice.find((x) => x.side === cue.side && x.face === cue.face && x.kept === null && x.at < at);
    if (d) {
      d.kept = cue.kept;
      d.keptAt = Math.max(at, d.at + TUMBLE_MS);
      return;
    }
    // The dice beat names a Loaded Dice pick that still lies on the deck: it stays for another
    // tumble and face hold beside the fresh throws, and jumps again as they land.
    const held = cue.kept && dice.find((x) => x.side === cue.side && x.face === cue.face && x.kept === true && x.at < at && at < dieUntil(x));
    if (held) {
      held.keptAt = Math.max(held.keptAt, at + TUMBLE_MS);
      return;
    }
  }
  const slot = dice.filter((x) => x.side === cue.side && at < dieUntil(x)).length;
  const kept = cue.kept ?? null;
  dice.push({ side: cue.side, face: cue.face, at, slot, kept, keptAt: at + TUMBLE_MS, from: null, yaw: yawOf(cue.side, slot, at) });
}

/** Drop the dice that have gone by `now`. */
export function pruneDice(dice: DieState[], now: number): void {
  for (let i = dice.length - 1; i >= 0; i--) if (now >= dieUntil(dice[i])) dice.splice(i, 1);
}

function yawOf(side: Side, slot: number, at: number): number {
  return ((side === "near" ? 0.35 : -0.5) + slot * 0.8 + ((at * 0.618) % 1) * 0.3) % (Math.PI / 2);
}

/**
 * Where each roller's first and second die land, [x, z]: at the thrower's inner side (camera.ts
 * MARK_X/MARK_Z: near -0.55, 2; far 0.6, -2), a step toward the foe so the body never hides it
 * from behind or side-on, and inside the wide shot so no shot change is needed to read it (fitWide
 * keeps every spot in the clear band: DICE_REACH). The near roller's land further forward (0.8 m
 * ahead of the mark): a laptop's wide shot crops the near fighter at mid-thigh, and the deck at its
 * feet is under the hand tray. Loaded Dice's second die lands a die-and-a-half further along the same side.
 */
const LAND: Readonly<Record<Side, readonly (readonly [number, number])[]>> = {
  near: [
    [0.1, 1.22],
    [0.36, 1.42],
  ],
  far: [
    [-0.02, -1.5],
    [-0.3, -1.72],
  ],
};

/**
 * The bottom and top of every spot a die can land on: the wide shot keeps them all inside the clear
 * band (camera.ts fitWide), so a landed face is never under the HUD.
 */
export const DICE_REACH: readonly Readonly<Vec3>[] = (["near", "far"] as const).flatMap((side) =>
  [0, 1].flatMap((slot) => {
    const [x, z] = LAND[side][slot];
    const y = deckY(z);
    // The top of a die standing up to show its face (poseDie's presentation).
    return [[x, y, z] as Vec3, [x, y + DIE_SIZE / 2 + PRESENT_LIFT + (DIE_SIZE * PRESENT_SCALE) / 2, z] as Vec3];
  }),
);

/** Where a die lands: beside its thrower, a second one beside the first. */
export function landOf(side: Side, slot: number, out: Vec3): Vec3 {
  const [x, z] = LAND[side][Math.min(slot, 1)];
  out[0] = x;
  out[1] = deckY(z) + DIE_SIZE / 2;
  out[2] = z;
  return out;
}

const spot: Vec3 = [0, 0, 0];
/** The middle of the live dice's landing spots into `out`, or false when no die is out. */
export function diceAim(dice: readonly DieState[], out: Vec3): boolean {
  if (dice.length === 0) return false;
  out[0] = out[1] = out[2] = 0;
  for (const d of dice) {
    landOf(d.side, d.slot, spot);
    for (let i = 0; i < 3; i++) out[i] += spot[i] / dice.length;
  }
  return true;
}

// ---- faces ---------------------------------------------------------------------------------------

/** Each face's outward normal in the die's own frame; opposite faces add to seven. */
export const FACE_NORMAL: Readonly<Record<number, Vec3>> = {
  1: [0, 1, 0],
  6: [0, -1, 0],
  2: [1, 0, 0],
  5: [-1, 0, 0],
  3: [0, 0, 1],
  4: [0, 0, -1],
};

const UP = new Vector3(0, 1, 0);
const tv = new Vector3();
const tq = new Quaternion();
const axis = new Vector3();

/** The turn that puts `face` on top, then spins it `yaw` about the vertical. */
export function faceUp(face: number, yaw: number, out: Quaternion): Quaternion {
  const n = FACE_NORMAL[face] ?? FACE_NORMAL[1];
  out.setFromUnitVectors(tv.set(n[0], n[1], n[2]), UP);
  return out.premultiply(tq.setFromAxisAngle(UP, yaw));
}

export interface DiePose {
  pos: Vec3;
  quat: Quaternion;
  scale: number;
  /** Height of the die's center above the deck under it (the shadow shrinks with it). */
  lift: number;
}

export const newDiePose = (): DiePose => ({ pos: [0, 0, 0], quat: new Quaternion(), scale: 1, lift: 0 });

const land: Vec3 = [0, 0, 0];
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
/** Overshoots a little and settles: the die pops up rather than sliding. */
const easeOutBack = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
const shown = new Quaternion();
const look = new Vector3();

/**
 * The die at stage ms `now`; false once it has gone (or before it is thrown). With `camera` (the
 * camera's world position) a landed die stands up to show its face to it; without, it lies flat.
 */
export function poseDie(d: DieState, now: number, out: DiePose, camera?: Readonly<Vec3>): boolean {
  if (now < d.at || now >= dieUntil(d)) return false;
  const from = d.from ?? landOf(d.side, d.slot, [0, 0, 0]);
  landOf(d.side, d.slot, land);
  const t = Math.min(1, (now - d.at) / TUMBLE_MS);
  const e = easeOut(t);
  out.pos[0] = from[0] + (land[0] - from[0]) * e;
  out.pos[2] = from[2] + (land[2] - from[2]) * e;
  // The main arc ends on the deck at LAND_AT; then a small hop settles it.
  const base = from[1] + (land[1] - from[1]) * Math.min(1, t / LAND_AT);
  const hop = t < LAND_AT ? ARC * 4 * (t / LAND_AT) * (1 - t / LAND_AT) : HOP * Math.sin((Math.PI * (t - LAND_AT)) / (1 - LAND_AT));
  out.pos[1] = base + hop;
  out.lift = out.pos[1] - deckY(out.pos[2]) - DIE_SIZE / 2;

  // The tumble unwinds to nothing exactly as the face settles, so the last frame is the roll.
  faceUp(d.face, d.yaw, out.quat);
  const left = (1 - t) * (1 - t);
  if (left > 0) {
    axis.set(0.8, 0.25, d.side === "near" ? -0.55 : 0.55).normalize();
    out.quat.multiply(tq.setFromAxisAngle(axis, SPIN * left));
  }

  // Standing up to show the face, once the tumble is over.
  const u = camera && t >= 1 ? easeOutBack(Math.min(1, (now - d.at - TUMBLE_MS) / PRESENT_MS)) : 0;
  if (u > 0 && camera) {
    out.pos[1] += PRESENT_LIFT * u;
    out.lift += PRESENT_LIFT * u;
    look.set(camera[0] - out.pos[0], camera[1] - out.pos[1], camera[2] - out.pos[2]).normalize();
    look.multiplyScalar(PRESENT_TIP).addScaledVector(UP, 1 - PRESENT_TIP).normalize();
    shown.setFromUnitVectors(UP, look).multiply(out.quat);
    out.quat.slerp(shown, Math.min(1, u));
  }

  let s = Math.min(1, 0.55 + (now - d.at) / 120) * (1 + (PRESENT_SCALE - 1) * u);
  const gone = d.kept === false ? d.keptAt : dieUntil(d) - FADE_MS;
  if (now >= gone) s *= 1 - (now - gone) / FADE_MS;
  if (d.kept === true && now >= d.keptAt && now < d.keptAt + KEEP_PULSE_MS) s *= 1 + 0.2 * Math.sin((Math.PI * (now - d.keptAt)) / KEEP_PULSE_MS);
  out.scale = Math.max(0, s);
  return out.scale > 0;
}

// ---- the mesh ------------------------------------------------------------------------------------

/** Pip spots on a face, in pip spacings from its center. */
const PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
  5: [[-1, -1], [-1, 1], [0, 0], [1, -1], [1, 1]],
  6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
};
const PIP_STEP = DIE_SIZE * 0.26;
const PIP_R = DIE_SIZE * 0.085;
/** The one is a single large red pip, as on Japanese dice. */
const ACE_R = DIE_SIZE * 0.17;

function pipGeometry(faces: readonly number[], radius: (face: number) => number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  const n = new Vector3();
  const u = new Vector3();
  const w = new Vector3();
  for (const face of faces) {
    const [nx, ny, nz] = FACE_NORMAL[face];
    n.set(nx, ny, nz);
    q.setFromUnitVectors(new Vector3(0, 0, 1), n);
    u.set(1, 0, 0).applyQuaternion(q);
    w.set(0, 1, 0).applyQuaternion(q);
    for (const [a, b] of PIPS[face]) {
      const g = new CircleGeometry(radius(face), 14);
      const p = n.clone().multiplyScalar(DIE_SIZE / 2 + 0.0015).addScaledVector(u, a * PIP_STEP).addScaledVector(w, b * PIP_STEP);
      g.applyMatrix4(m.compose(p, q, new Vector3(1, 1, 1)));
      parts.push(g);
    }
  }
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

export interface DiceSkin {
  /** The body's material (shared by every die in the skin). */
  body(): Material;
  pip: string;
  ace: string;
}

/**
 * The dice skins (engine/content/cosmetics.ts diceSkin). The lantern's glow stays at 0.25, under
 * the bloom's start, so a lit paper die reads warm without turning into a light of its own.
 */
export const DICE_SKINS: Readonly<Record<string, DiceSkin>> = {
  // Washi ivory with sumi pips and a red ace, as Japanese dice are.
  "dice-bone": { body: () => sharedToon(PIGMENT.white), pip: PIGMENT.sumi, ace: PIGMENT.vermilion },
  // Warm cedar wood with cream pips.
  "dice-cedar": { body: () => sharedToon(PIGMENT.cedar), pip: PIGMENT.washi, ace: PIGMENT.washi },
  // Polished jade with a pale sheen, and gold inlaid pips.
  "dice-jade": { body: () => coatMaterial({ pigment: PIGMENT.jade }, PIGMENT.frost, 0.35), pip: PIGMENT.gold, ace: PIGMENT.goldLight },
  // Vermilion lantern paper lit from inside, sumi pips and a gold ace.
  "dice-lantern": { body: () => coatMaterial({ pigment: PIGMENT.vermilion, glow: 0.25 }, PIGMENT.goldLight, 0.2), pip: PIGMENT.sumi, ace: PIGMENT.gold },
};

const pipPaint = new Map<string, MeshBasicMaterial>();
function pipMaterial(hex: string): MeshBasicMaterial {
  let m = pipPaint.get(hex);
  if (!m) pipPaint.set(hex, (m = new MeshBasicMaterial({ color: hex, fog: true })));
  return m;
}

/**
 * The Loaded Dice card's held pair (the props manifest's dicepair roles) in `skin`, so the dice in
 * hand are the dice thrown; the bone skin and an unknown one keep the pair as made.
 */
export function diceRoles(skin: string): ((role: string) => Material | null) | undefined {
  const look = skin === "dice-bone" ? undefined : DICE_SKINS[skin];
  if (!look) return undefined;
  return (role) => {
    if (role === "body" || role === "body2") return look.body();
    if (role === "pip" || role === "pip2") return pipMaterial(look.pip);
    return role === "pipRed" ? pipMaterial(look.ace) : null;
  };
}

/** A die in `skin` (bone when unknown) with an ink outline, centered on its origin. */
export function buildDie(skin = "dice-bone"): Group {
  const look = DICE_SKINS[skin] ?? DICE_SKINS["dice-bone"];
  const g = new Group();
  g.name = "die";
  const body = new Mesh(new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 3, DIE_SIZE * 0.16), look.body());
  addOutline(body);
  const pips = new Mesh(pipGeometry([2, 3, 4, 5, 6], () => PIP_R), pipMaterial(look.pip));
  const ace = new Mesh(pipGeometry([1], () => ACE_R), pipMaterial(look.ace));
  g.add(body, pips, ace);
  return g;
}

/** Free a die's geometry (materials are shared across dice). */
export function disposeDie(g: Group): void {
  g.traverse((o) => {
    if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose();
  });
}

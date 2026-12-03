// Off-hand IK: a two-handed weapon hangs on one hand's socket, so the other hand is laid on the
// weapon's grip by an analytic two-bone solve (shoulder, elbow, wrist) after the pose is applied.
// The clip keeps the arm's character: the elbow bends toward where the clip put it, and the solve is
// blended in by the pose's two-hand weight, so a clip that lets go just fades it out.
//
// The vector solve (solveTwoBone) is pure maths; reachArm works on any Object3D chain, the graybox's
// joints and the skinned model's alike (the model's bones copy the joints afterwards).
import { Matrix4, Quaternion, Vector3, type Object3D } from "three";

/** Closer than this, a direction is taken as no direction (a target on the shoulder). */
const EPS = 1e-6;

const toT = new Vector3();
const side = new Vector3();
const FALLBACK_POLE = new Vector3(0, 0, -1);
const FALLBACK_AXIS = new Vector3(0, -1, 0);

/**
 * The elbow of a two-bone limb from `root` (shoulder) with bones `a` (upper) and `b` (lower), so
 * that the lower bone's end lands on `target`, bending toward `pole`. An unreachable target is
 * clamped: the limb straightens toward it (too far) or folds as far as the bones allow (too near).
 * Writes the elbow to `outElbow` and returns the distance from root to the reached wrist.
 */
export function solveTwoBone(root: Vector3, target: Vector3, a: number, b: number, pole: Vector3, outElbow: Vector3): number {
  toT.subVectors(target, root);
  const len = toT.length();
  const d = Math.min(a + b, Math.max(Math.abs(a - b), len));
  if (len > EPS) toT.multiplyScalar(1 / len);
  else toT.copy(FALLBACK_AXIS);
  // The bend plane holds the root, the target and the pole; `side` is the in-plane direction away
  // from the line to the target, toward the pole.
  side.subVectors(pole, root);
  side.addScaledVector(toT, -side.dot(toT));
  if (side.lengthSq() < EPS * EPS) {
    side.copy(FALLBACK_POLE).addScaledVector(toT, -FALLBACK_POLE.dot(toT));
    if (side.lengthSq() < EPS * EPS) side.set(1, 0, 0).addScaledVector(toT, -toT.x);
  }
  side.normalize();
  // Law of cosines: the angle at the root between the upper bone and the line to the wrist.
  const cos = d > EPS ? Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))) : 1;
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  outElbow.copy(root).addScaledVector(toT, a * cos).addScaledVector(side, a * sin);
  return d;
}

/** The free arm: upper arm, forearm and hand, each the child of the one before. */
export interface ArmChain {
  readonly upper: Object3D;
  readonly lower: Object3D;
  readonly hand: Object3D;
}

const S = new Vector3();
const E = new Vector3();
const E2 = new Vector3();
const W2 = new Vector3();
const goal = new Vector3();
const from = new Vector3();
const to = new Vector3();
const qU = new Quaternion();
const qL = new Quaternion();
const qLi = new Quaternion();
const qHand = new Quaternion();
const qD = new Quaternion();
const qFk = new Quaternion();

/** The shortest turn taking direction `a` onto direction `b` (both non-zero). */
function turnFromTo(a: Vector3, b: Vector3, out: Quaternion): Quaternion {
  if (a.lengthSq() < EPS * EPS || b.lengthSq() < EPS * EPS) return out.identity();
  return out.setFromUnitVectors(from.copy(a).normalize(), to.copy(b).normalize());
}

/**
 * Lay `arm`'s hand on `target` (a point in the frame of `arm.upper`'s parent). `effector` is the
 * point of the hand that should touch it (its palm, in the hand's frame), and `handTurn`, when given,
 * the hand's wanted turn in the same parent frame (so the fist closes along the handle). `weight`
 * 0-1 blends from the arm as posed to the solve. Only the three local turns change.
 */
export function reachArm(arm: ArmChain, target: Vector3, effector: Vector3, handTurn: Quaternion | null, weight: number): void {
  if (weight <= 0) return;
  const { upper, lower, hand } = arm;
  // The arm as posed, in the parent frame.
  qU.copy(upper.quaternion);
  qL.copy(qU).multiply(lower.quaternion);
  S.copy(upper.position);
  E.copy(lower.position).applyQuaternion(qU).add(S);
  qHand.copy(handTurn ?? qFk.copy(qL).multiply(hand.quaternion));
  // Where the wrist must be for the palm to sit on the target with the hand turned so.
  goal.copy(effector).applyQuaternion(qHand);
  goal.subVectors(target, goal);

  const a = lower.position.length();
  const b = hand.position.length();
  solveTwoBone(S, goal, a, b, E, E2);
  // Swing the upper arm so the elbow lands on E2, then the forearm so the wrist lands on the goal.
  qU.premultiply(turnFromTo(from.subVectors(E, S), to.subVectors(E2, S), qD));
  qL.copy(qU).multiply(lower.quaternion);
  W2.copy(hand.position).applyQuaternion(qL).add(E2);
  qL.premultiply(turnFromTo(from.subVectors(W2, E2), to.subVectors(goal, E2), qD));

  // Back to local turns (the upper's is already one), then blend from the posed ones.
  qLi.copy(qU).invert().multiply(qL);
  const qHi = qFk.copy(qL).invert().multiply(qHand);
  upper.quaternion.slerp(qU, weight);
  lower.quaternion.slerp(qLi, weight);
  hand.quaternion.slerp(qHi, weight);
}

const m = new Matrix4();
const chainM = new Matrix4();

/**
 * The matrix taking `node`'s frame into `ancestor`'s, from the local transforms between them (no
 * world matrices needed, so it is right before the stage has placed or updated anything).
 */
export function frameIn(node: Object3D, ancestor: Object3D, out: Matrix4): Matrix4 {
  out.identity();
  for (let n: Object3D | null = node; n && n !== ancestor; n = n.parent) {
    m.compose(n.position, n.quaternion, n.scale);
    out.premultiply(m);
  }
  return out;
}

/** `local` (a point in `node`'s frame) in `ancestor`'s frame. */
export function pointIn(node: Object3D, ancestor: Object3D, local: Vector3, out: Vector3): Vector3 {
  return out.copy(local).applyMatrix4(frameIn(node, ancestor, chainM));
}

/** `node`'s turn in `ancestor`'s frame (scale ignored). */
export function turnIn(node: Object3D, ancestor: Object3D, out: Quaternion): Quaternion {
  out.identity();
  for (let n: Object3D | null = node; n && n !== ancestor; n = n.parent) out.premultiply(n.quaternion);
  return out;
}

/**
 * How far along its reach the free arm may stretch for a grip before the weapon is drawn in to
 * meet it: a dead-straight arm reads stiff, and short of this the elbow keeps a little bend.
 */
const COMFORT = 0.9;

const gripAt = new Vector3();
const socketAt = new Vector3();
const pull = new Vector3();
const qHold = new Quaternion();

/**
 * Hold a weapon in both hands: `free`'s palm (`freeSocket`) closes on `grip`, a point in the frame
 * of the hand socket `holdSocket` that the weapon hangs on. When the grip is further from the free
 * shoulder than it can comfortably reach (the clips swing the weapon hand wide of the body), the
 * holding hand is first drawn in toward it, turned as the clip turned it, so the weapon keeps its
 * angle and only moves. Both arms hang off the same chest. `weight` 0-1 blends the whole hold.
 */
export function holdTwoHanded(
  hold: ArmChain,
  holdSocket: Object3D,
  free: ArmChain,
  freeSocket: Object3D,
  grip: Vector3,
  weight: number,
): void {
  const chest = hold.upper.parent;
  if (weight <= 0 || !chest) return;
  pointIn(holdSocket, chest, grip, gripAt);
  turnIn(hold.hand, chest, qHold);
  const shoulder = free.upper.position;
  const reach = COMFORT * (free.lower.position.length() + free.hand.position.length() + freeSocket.position.length());
  const over = gripAt.distanceTo(shoulder) - reach;
  if (over > 0) {
    pointIn(holdSocket, chest, socketAt.set(0, 0, 0), socketAt);
    pull.subVectors(shoulder, gripAt).normalize().multiplyScalar(over * weight);
    reachArm(hold, socketAt.add(pull), holdSocket.position, qHold, 1);
    pointIn(holdSocket, chest, grip, gripAt);
  }
  reachArm(free, gripAt, freeSocket.position, qHold, weight);
}

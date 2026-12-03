// The graybox fighter's bone hierarchy and the flat pose vector the pose library fills.
// Pure: no three.js here, so the pose maths is unit-tested in node.
//
// AXES (fighter-local): +z is the way the fighter faces, +y is up, the fighter's LEFT is +x.
// Every joint holds an XYZ Euler rotation in radians, applied to the bone at rest:
//   arms and legs hang straight down (-y) at rest, the spine and head point up (+y).
//   x < 0 swings an arm or leg FORWARD (raise), x > 0 swings it back; x > 0 tilts the spine FORWARD.
//   An elbow bends with x < 0, a knee with x > 0.
//   z > 0 swings a LEFT limb out to the side; z < 0 swings a RIGHT limb out.

export const JOINTS = [
  "hips",
  "spine",
  "chest",
  "head",
  "armL",
  "foreL",
  "handL",
  "armR",
  "foreR",
  "handR",
  "legL",
  "shinL",
  "legR",
  "shinR",
] as const;

export type JointName = (typeof JOINTS)[number];

export const JOINT_INDEX: Readonly<Record<JointName, number>> = Object.fromEntries(
  JOINTS.map((j, i) => [j, i]),
) as Record<JointName, number>;

/** The parent of each joint (hips is the root). */
export const PARENT: Readonly<Record<JointName, JointName | null>> = {
  hips: null,
  spine: "hips",
  chest: "spine",
  head: "chest",
  armL: "chest",
  foreL: "armL",
  handL: "foreL",
  armR: "chest",
  foreR: "armR",
  handR: "foreR",
  legL: "hips",
  shinL: "legL",
  legR: "hips",
  shinR: "legR",
};

/**
 * Root offset (x, y, z), one Euler triple per joint, then the ground weight: 1 lets the pose
 * library drop the hips so the lowest foot stays on the deck (bent knees never sink the feet),
 * 0 leaves the authored root height alone (a knockout fall, a get-up). Last, the two-hand weight:
 * how far the free hand reaches onto a two-handed weapon's grip (ik.ts), 0 leaving the arm as
 * the clip posed it. Then the emote props a clip brings out of nowhere (fighterModel.ts): `fan`, a
 * folded fan in the right hand (0 hidden, 0-1 growing in closed, 1-2 opening), and `mane`, the
 * kabuki lion's mane on the head (0 hidden, 1 full). All are weights, so they blend through keys and
 * crossfades like the angles.
 */
export const GROUND_INDEX = 3 + JOINTS.length * 3;
export const TWO_HAND_INDEX = GROUND_INDEX + 1;
export const FAN_INDEX = TWO_HAND_INDEX + 1;
export const MANE_INDEX = FAN_INDEX + 1;
export const POSE_LENGTH = MANE_INDEX + 1;

export type Pose = Float32Array;

export function newPose(): Pose {
  return new Float32Array(POSE_LENGTH);
}

/** Index of joint `j`'s x rotation in a Pose. */
export function rotIndex(j: JointName): number {
  return 3 + JOINT_INDEX[j] * 3;
}

/**
 * Where each joint sits on its parent at rest, in meters, for a body of scale 1. The hips sit
 * `HIP_HEIGHT` above the soles (hip joint 0.03 below, then thigh and shin 0.44 each); a preset
 * scales the whole figure.
 */
export const HIP_HEIGHT = 0.91;
export const BONE_OFFSET: Readonly<Record<JointName, readonly [number, number, number]>> = {
  hips: [0, HIP_HEIGHT, 0],
  spine: [0, 0.08, 0],
  chest: [0, 0.24, 0],
  head: [0, 0.3, 0],
  armL: [0.21, 0.24, 0],
  foreL: [0, -0.3, 0],
  handL: [0, -0.27, 0],
  armR: [-0.21, 0.24, 0],
  foreR: [0, -0.3, 0],
  handR: [0, -0.27, 0],
  legL: [0.11, -0.03, 0],
  shinL: [0, -0.44, 0],
  legR: [-0.11, -0.03, 0],
  shinR: [0, -0.44, 0],
};

/** Knee to sole (the foot hangs below the shin's end; there is no foot joint). */
export const SHIN_LENGTH = 0.44;

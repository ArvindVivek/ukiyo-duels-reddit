// The skinned Blender Wanderer (public/assets/fighters, built by art/blender/characters) worn over
// the procedural rig. The rig's joints stay the fighter's skeleton: poses turn them, props hang on
// them, and every frame their turns are copied onto the matching bones. The bones were bound in a
// T-pose (arms out along x) while the rig's arms hang at rest, so each bone keeps a rest turn that
// lowers its arm; with the joints moved onto the bones' places, every mapped bone sits exactly on
// its joint, and a prop in the rig's hand is in the model's fist.
//
// The pure half (rigGlb, driveGlb, groundFix) works on any Object3D tree and is tested in node; the
// look half (dressGlb) makes the toon paint, the skinned ink hull and the face.
import {
  BackSide,
  Color,
  MeshToonMaterial,
  Quaternion,
  ShaderMaterial,
  SkinnedMesh,
  Vector3,
  type Bone,
  type BufferGeometry,
  type Group,
  type Object3D,
  type Texture,
} from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { DyeSet } from "../../shared/engine/content/cosmetics";
import { dyeBases, dyedFighterToon, dyeUniforms, setDyeUniforms } from "./dye";
import { PIGMENT } from "./palette";
import { BONE_OFFSET, GROUND_INDEX, JOINTS, PARENT, SHIN_LENGTH, rotIndex, type JointName, type Pose } from "./rig";
import { FIGHTER_OUTLINE_WIDTH, HULL_TAG, fighterToon } from "./toon";

export const glbUrl = (stem: string) => `/assets/fighters/${stem}.glb`;

/**
 * Model meters per rig meter. The models carry a big Supercell head (about 0.35 of standing height)
 * on short legs, so matching the graybox's hips (1.82) made them half a meter taller than it. At
 * 1.3 they stand as tall as the graybox did (about 1.8 m to the crown at height 1), which the
 * cameras and the props were framed for.
 */
export const GLB_SCALE = 1.3;

/** The bone each rig joint drives. The head joint is the neck's base, so it turns the neck too. */
export const BONE_OF: Readonly<Record<JointName, string>> = {
  hips: "pelvis",
  spine: "spine_01",
  chest: "spine_03",
  head: "neck_01",
  armL: "upperarm_l",
  foreL: "lowerarm_l",
  handL: "hand_l",
  armR: "upperarm_r",
  foreR: "lowerarm_r",
  handR: "hand_r",
  legL: "thigh_l",
  shinL: "calf_l",
  legR: "thigh_r",
  shinR: "calf_r",
};

/** The grip bones the export placed in each fist (props mount on the rig's sockets, moved here). */
export const GRIP_BONE = { L: "socket_hand_L", R: "socket_hand_R" } as const;

/**
 * How much bigger a held prop is drawn in the model's hands than in the graybox's. The props were
 * sized for the graybox's small hands, and the model's chunky fists closed right over a vial and a
 * katana's hilt and guard. At 1.4 a vial, a cup or a die shows above the knuckles and a blade clears
 * the fist, while a polearm or a tower shield still fits the frame.
 */
export const GLB_PROP_SCALE = 1.4;

/** Move the rig's prop sockets onto the model's grips, and draw what they hold at the model's size. */
export function seatSockets(sockets: { readonly L: Object3D; readonly R: Object3D }, rig: GlbRig): void {
  for (const s of ["L", "R"] as const) {
    sockets[s].position.copy(rig.grip[s]);
    sockets[s].scale.setScalar(GLB_PROP_SCALE);
  }
}

/** Joints whose rest turn hangs the arm: the whole arm, shoulder to wrist, swings down as one. */
const HANG: Readonly<Partial<Record<JointName, readonly [string, string]>>> = {
  armL: ["upperarm_l", "hand_l"],
  foreL: ["upperarm_l", "hand_l"],
  handL: ["upperarm_l", "hand_l"],
  armR: ["upperarm_r", "hand_r"],
  foreR: ["upperarm_r", "hand_r"],
  handR: ["upperarm_r", "hand_r"],
};

const DOWN = new Vector3(0, -1, 0);

export interface GlbRig {
  /** Every bone, parents first. */
  readonly bones: readonly Bone[];
  /** Each bone's parent's index in `bones`, or -1 when its parent is not a bone. */
  readonly parent: readonly number[];
  /** The joint driving each bone, or null for a bone that follows its parent (fingers, neck tip). */
  readonly joint: readonly (JointName | null)[];
  /** Bind-pose local turn and offset of each bone. */
  readonly bindQ: readonly Quaternion[];
  readonly bindT: readonly Vector3[];
  /**
   * Each bone's bind turn and place in the model frame. Gear hangs from these, never from the
   * skin's inverse bind matrices: the optimizer folds its unpacking transform into those.
   */
  readonly bindW: { readonly q: readonly Quaternion[]; readonly p: readonly Vector3[] };
  /** For a bone under a non-bone, that parent's turn and place in the model frame. */
  readonly outerQ: readonly (Quaternion | null)[];
  readonly outerP: readonly (Vector3 | null)[];
  /** Each mapped bone's turn in the model frame with the rig at rest (arms hanging). */
  readonly restQ: readonly Quaternion[];
  /** Where each joint sits on its parent joint at rest (rig meters): the joints are moved here. */
  readonly offset: Readonly<Record<JointName, Vector3>>;
  /** The grip in each hand, in the hand joint's frame (rig meters). */
  readonly grip: { readonly L: Vector3; readonly R: Vector3 };
  /** Thigh (hip to knee) and shin (knee to sole) heights at rest, rig meters. */
  readonly legs: { readonly thigh: number; readonly shin: number };
  /** The pelvis, and its parent's (fixed) turn and place in the model frame. */
  readonly hips: number;
  readonly hipsParentQ: Quaternion;
  readonly hipsParentP: Vector3;
  /** Model meters per rig meter. */
  readonly scale: number;
}

/**
 * Read the bind skeleton under `model` (a fresh clone with no parent, so its world is the model
 * frame) and work out the rest turns and joint places. Null when a mapped bone is missing.
 */
export function rigGlb(model: Object3D, scale = GLB_SCALE): GlbRig | null {
  model.updateMatrixWorld(true);
  const bones: Bone[] = [];
  model.traverse((o) => {
    if ((o as Bone).isBone) bones.push(o as Bone);
  });
  const index = new Map(bones.map((b, i) => [b, i]));
  const byName = new Map(bones.map((b, i) => [b.name, i]));
  for (const b of [...Object.values(BONE_OF), GRIP_BONE.L, GRIP_BONE.R]) if (!byName.has(b)) return null;
  const jointOf = new Map(JOINTS.map((j) => [BONE_OF[j], j]));

  const n = bones.length;
  const parent = bones.map((b) => index.get(b.parent as Bone) ?? -1);
  const joint = bones.map((b) => jointOf.get(b.name) ?? null);
  const bindQ = bones.map((b) => b.quaternion.clone());
  const bindT = bones.map((b) => b.position.clone());
  const outerQ: (Quaternion | null)[] = [];
  const outerP: (Vector3 | null)[] = [];
  const s = new Vector3();
  for (let i = 0; i < n; i++) {
    if (parent[i] >= 0) {
      outerQ.push(null);
      outerP.push(null);
      continue;
    }
    const q = new Quaternion();
    const p = new Vector3();
    bones[i].parent?.matrixWorld.decompose(p, q, s);
    outerQ.push(q);
    outerP.push(p);
  }

  // Bind world frames, then the rest frames with the arms hung.
  const bindW = chain(bones.length, parent, outerQ, outerP, bindQ, bindT, () => null);
  const bindPos = (name: string) => bindW.p[byName.get(name)!];
  const hang = new Map<JointName, Quaternion>();
  for (const [j, [from, to]] of Object.entries(HANG) as [JointName, readonly [string, string]][]) {
    const dir = bindPos(to).clone().sub(bindPos(from)).normalize();
    hang.set(j, new Quaternion().setFromUnitVectors(dir, DOWN));
  }
  const rest = chain(n, parent, outerQ, outerP, bindQ, bindT, (i) => {
    const j = joint[i];
    return j ? (hang.get(j) ?? new Quaternion()).clone().multiply(bindW.q[i]) : null;
  });
  const restQ = rest.q;
  // The pelvis is placed by the hips joint in its parent's frame, so nothing above it may move.
  const hips = byName.get(BONE_OF.hips)!;
  for (let i = parent[hips]; i >= 0; i = parent[i]) if (joint[i]) return null;
  const hipsParentQ = parent[hips] >= 0 ? rest.q[parent[hips]] : outerQ[hips]!;
  const hipsParentP = parent[hips] >= 0 ? rest.p[parent[hips]] : outerP[hips]!;
  const at = (name: string) => rest.p[byName.get(name)!].clone().multiplyScalar(scale);

  const offset = {} as Record<JointName, Vector3>;
  for (const j of JOINTS) {
    const up = PARENT[j];
    offset[j] = up ? at(BONE_OF[j]).sub(at(BONE_OF[up])) : at(BONE_OF[j]);
  }
  const grip = { L: at(GRIP_BONE.L).sub(at(BONE_OF.handL)), R: at(GRIP_BONE.R).sub(at(BONE_OF.handR)) };
  // The soles are the model's floor (y = 0); the shorter leg decides, as on the rig.
  const knee = Math.min(at(BONE_OF.shinL).y, at(BONE_OF.shinR).y);
  const hip = Math.min(at(BONE_OF.legL).y, at(BONE_OF.legR).y);
  return { bones, parent, joint, bindQ, bindT, bindW, outerQ, outerP, restQ, offset, grip, legs: { thigh: hip - knee, shin: knee }, hips, hipsParentQ, hipsParentP, scale };
}

/** World (model-frame) turns and places down the bone tree; `fixed(i)` overrides a bone's turn. */
function chain(
  n: number,
  parent: readonly number[],
  outerQ: readonly (Quaternion | null)[],
  outerP: readonly (Vector3 | null)[],
  localQ: readonly Quaternion[],
  localT: readonly Vector3[],
  fixed: (i: number) => Quaternion | null,
): { q: Quaternion[]; p: Vector3[] } {
  const q: Quaternion[] = [];
  const p: Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const up = parent[i];
    const pq = up >= 0 ? q[up] : outerQ[i]!;
    const pp = up >= 0 ? p[up] : outerP[i]!;
    q.push(fixed(i) ?? pq.clone().multiply(localQ[i]));
    p.push(localT[i].clone().applyQuaternion(pq).add(pp));
  }
  return { q, p };
}

const jointW = Object.fromEntries(JOINTS.map((j) => [j, new Quaternion()])) as Record<JointName, Quaternion>;
const boneW: Quaternion[] = [];
const tq = new Quaternion();
const tv = new Vector3();

/**
 * Turn the bones to the joints: each mapped bone takes its joint's turn in the body frame on top of
 * its rest turn; the others keep their bind turn on their parent. The pelvis follows the hips joint.
 * The joints' local quaternions must be current (Object3D keeps them in step with `rotation`).
 */
export function driveGlb(rig: GlbRig, joints: Readonly<Record<JointName, Object3D>>): void {
  for (const j of JOINTS) {
    const up = PARENT[j];
    jointW[j].copy(joints[j].quaternion);
    if (up) jointW[j].premultiply(jointW[up]);
  }
  const { bones, parent, joint } = rig;
  for (let i = 0; i < bones.length; i++) {
    const up = parent[i];
    const pq = up >= 0 ? boneW[up] : rig.outerQ[i]!;
    const w = (boneW[i] ??= new Quaternion());
    const j = joint[i];
    if (j) w.copy(jointW[j]).multiply(rig.restQ[i]);
    else w.copy(pq).multiply(rig.bindQ[i]);
    bones[i].quaternion.copy(tq.copy(pq).invert().multiply(w));
  }
  // The hips joint's place, in model meters, put into the pelvis's parent's frame.
  tv.copy(joints.hips.position).multiplyScalar(1 / rig.scale).sub(rig.hipsParentP);
  bones[rig.hips].position.copy(tv.applyQuaternion(tq.copy(rig.hipsParentQ).invert()));
}

// The rig's leg, as the pose library grounds it (poses.ts groundPose).
const RIG_THIGH = -BONE_OFFSET.shinL[1];
const RIG_SHIN = SHIN_LENGTH;

function legDrop(pose: Pose, leg: JointName, shin: JointName, thigh: number, shank: number): number {
  const li = rotIndex(leg);
  const a = pose[rotIndex("hips")] + pose[li];
  return (thigh * Math.cos(a) + shank * Math.cos(a + pose[rotIndex(shin)])) * Math.cos(pose[li + 2]);
}

/**
 * How much higher the hips go on the model's legs than on the rig's, for a pose the pose library
 * grounded with the rig's: its bent knees drop the feet by a different amount, and this keeps the
 * lower foot on the deck (by the pose's ground weight, as the library does).
 */
export function groundFix(pose: Pose, legs: GlbRig["legs"]): number {
  const w = pose[GROUND_INDEX];
  if (w <= 0) return 0;
  const drop = (t: number, s: number) => Math.max(legDrop(pose, "legL", "shinL", t, s), legDrop(pose, "legR", "shinR", t, s));
  const rig = drop(RIG_THIGH, RIG_SHIN) - (RIG_THIGH + RIG_SHIN);
  const glb = drop(legs.thigh, legs.shin) - (legs.thigh + legs.shin);
  return (glb - rig) * w;
}

// ---- the look ---------------------------------------------------------------------------------------

/** UV offsets into the face atlas (public/assets/fighters/manifest.json `face.uvOffset`). */
export const FACE_OFFSET = { neutral: [0, 0], attack: [0.5, 0], hurt: [0, 0.5], ko: [0.5, 0.5] } as const;
export type Face = keyof typeof FACE_OFFSET;

const SKINNED_OUTLINE_VERT = /* glsl */ `
  uniform float uWidth;
  #include <common>
  #include <skinning_pars_vertex>
  void main() {
    vec3 objectNormal = vec3(normal);
    vec3 transformed = vec3(position);
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>
    vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
    vec3 n = normalize(normalMatrix * objectNormal);
    // As toon.ts: grow with depth, so a line is about the same width in pixels near and far.
    mvPosition.xyz += n * uWidth * clamp(-mvPosition.z, 1.5, 40.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const OUTLINE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  #include <common>
  void main() {
    gl_FragColor = vec4(uColor, 1.0);
    #include <colorspace_fragment>
  }
`;

/** The fighter's ink line for skinned meshes: toon.ts's fighter outline, bent by the bones. */
export function skinnedOutline(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uWidth: { value: FIGHTER_OUTLINE_WIDTH }, uColor: { value: new Color(PIGMENT.sumi) } },
    vertexShader: SKINNED_OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
    side: BackSide,
    fog: false,
  });
}

/** Smooth normals across every edge, once per source geometry (clones share it); gear.ts hulls its parts too. */
const hulls = new WeakMap<BufferGeometry, BufferGeometry>();
export function glbHull(g: BufferGeometry): BufferGeometry {
  let h = hulls.get(g);
  if (!h) {
    h = toCreasedNormals(g, Math.PI);
    for (const name of Object.keys(h.attributes)) if (name.startsWith("color") || name === "uv") h.deleteAttribute(name);
    hulls.set(g, h);
  }
  return h;
}

/** The userData flag on the face decal's paint: the hit flash leaves it as made (fighterModel `flashPaint`). */
export const DECAL_PAINT = "ukiyo_decal";

export interface GlbFighter {
  /** The model, to hang under the fighter's body (it is already scaled to rig meters). */
  readonly root: Group;
  readonly rig: GlbRig;
  /** The fighter's own materials, which the hit flash tints (all but the face decal, `DECAL_PAINT`). */
  readonly paints: readonly MeshToonMaterial[];
  readonly outline: ShaderMaterial;
  setFace(face: Face): void;
  /** Dyes the cloth by the model's dye mask (dye.ts); a null channel stays as made. */
  setDyes(dyes: DyeSet): void;
  dispose(): void;
}

/** Each source model's dye channel lumas (dye.ts dyeBases), measured once and shared by its copies. */
const bases = new WeakMap<Object3D, [number, number, number]>();

/**
 * A fighter's own copy of the loaded `scene`: toon paint from the flat albedo (COLOR_0), dyed by the
 * dye mask (COLOR_1, dye.ts), a skinned ink hull on the body and the hat, and its own face texture
 * so its expression is its own. Null when the skeleton is not the one the rig expects.
 */
export function dressGlb(scene: Object3D, scale = GLB_SCALE): GlbFighter | null {
  const root = cloneSkinned(scene) as Group;
  root.name = "fighter-glb";
  const rig = rigGlb(root, scale);
  if (!rig) return null;
  root.scale.setScalar(scale);

  const outline = skinnedOutline();
  const paints: MeshToonMaterial[] = [];
  const faces: Texture[] = [];
  const meshes: SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh);
  });
  const isDecal = (m: SkinnedMesh) => (m.material as MeshToonMaterial).userData.ukiyo_kind === "decal";
  let base = bases.get(scene);
  if (!base) bases.set(scene, (base = dyeBases(meshes.filter((m) => !isDecal(m)).map((m) => m.geometry))));
  const dye = dyeUniforms(base);
  for (const m of meshes) {
    // The arms swing far past the bind pose's bounds.
    m.frustumCulled = false;
    const src = m.material as MeshToonMaterial;
    const decal = isDecal(m);
    const paint = decal ? fighterToon("#ffffff") : dyedFighterToon(dye);
    paints.push(paint);
    if (decal) {
      paint.userData[DECAL_PAINT] = true;
      // The face is a cut-out over the head with no hull of its own; without its atlas it would be
      // a blank card over the face, so it is hidden.
      if (src.map) {
        const map = src.map.clone();
        faces.push(map);
        paint.map = map;
        paint.alphaTest = 0.5;
      } else m.visible = false;
      m.material = paint;
      continue;
    }
    m.material = paint;
    const hull = new SkinnedMesh(glbHull(m.geometry), outline);
    hull.name = HULL_TAG;
    hull.userData[HULL_TAG] = true;
    hull.frustumCulled = false;
    hull.raycast = () => {};
    hull.bind(m.skeleton, m.bindMatrix);
    m.add(hull);
  }

  return {
    root,
    rig,
    paints,
    outline,
    setFace(face) {
      const [u, v] = FACE_OFFSET[face];
      for (const t of faces) t.offset.set(u, v);
    },
    setDyes(dyes) {
      setDyeUniforms(dye, dyes);
    },
    dispose() {
      for (const p of paints) p.dispose();
      for (const t of faces) t.dispose();
      outline.dispose();
      for (const m of meshes) m.skeleton.dispose();
    },
  };
}

// Worn gear in 3D (engine/content/cosmetics.ts headwear, mask and back): rigid Blender parts from
// gear.glb (art/blender/characters), hung on a skinned fighter's bones. Every part was modeled on
// the reference Wanderer at the bind pose, in the fighter files' model space; the manifest's `fit`
// moves and scales it to sit on each other Wanderer (a sumo's wide face, a tanuki's round head).
// A part rides one bone (a mask or a helmet the head, a quiver the back socket), so it follows
// every pose without skinning. The graybox wears none: only the loaded model has the bones.
//
// The file and its manifest entry load once a page. A missing file leaves every fighter bare,
// with one console warning.
import {
  Matrix4,
  Mesh,
  Vector3,
  type Bone,
  type Group,
  type MeshStandardMaterial,
  type MeshToonMaterial,
  type Object3D,
} from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GEAR_DEFAULT, gearIn, type Gear } from "../../shared/engine/content/cosmetics";
import { glbHull, type GlbFighter } from "./fighterGlb";
import { CAN_LOAD, loadGlb, trackLoad } from "./glb";
import { vividColor } from "./palette";
import { HULL_TAG, fighterToon } from "./toon";

export const FIGHTER_MANIFEST_URL = "/assets/fighters/manifest.json";

/**
 * A part's move onto one Wanderer, in model meters; absent means it fits as modeled. The scale is
 * one number, or one per axis for headwear that wraps a head (heads are eggs of every shape).
 */
export interface GearFit {
  readonly t?: readonly [number, number, number];
  readonly s?: number | readonly [number, number, number];
}

/** The fighters manifest's `gear` entry. */
export interface GearManifest {
  readonly file: string;
  readonly parts: Readonly<Record<string, { readonly bone: string; readonly tris?: number }>>;
  /** Wanderer file stem, then part id. */
  readonly fit?: Readonly<Record<string, Readonly<Record<string, GearFit>>>>;
}

export interface GearKit {
  readonly manifest: GearManifest;
  readonly gltf: GLTF;
}

let kit: GearKit | null = null;
let asked = false;

/** The loaded gear if it is in, else null; the first ask starts the one load. */
export function gearNow(): GearKit | null {
  if (kit || asked || !CAN_LOAD) return kit;
  asked = true;
  void trackLoad(fetch(FIGHTER_MANIFEST_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`fighters manifest ${r.status}`);
      return r.json() as Promise<{ gear?: GearManifest }>;
    })
    .then((m) => {
      if (!m.gear?.file) throw new Error("the fighters manifest lists no gear");
      const manifest = m.gear;
      return loadGlb(`/assets/fighters/${manifest.file}`).then((gltf) => {
        kit = { manifest, gltf };
      });
    })
    .catch((e) => console.warn("[stage] gear failed to load; fighters wear none", e)));
  return null;
}

/** For tests: use this kit without fetching it (null forgets it, and the next ask fetches again). */
export function setGearKit(next: GearKit | null): void {
  kit = next;
  asked = !!next;
}

// ---- the fit -------------------------------------------------------------------------------------

/**
 * A fit as a model-space matrix: move by `t`, then scale by `s` about `origin` (the bone's bind
 * place), so a bigger mask grows out from the head, not from the floor: p' = o + s(p + t - o).
 */
export function fitMatrix(fit: GearFit | undefined, origin: Vector3, out = new Matrix4()): Matrix4 {
  const s = fit?.s ?? 1;
  const [sx, sy, sz] = typeof s === "number" ? [s, s, s] : s;
  const [tx, ty, tz] = fit?.t ?? [0, 0, 0];
  return out.makeScale(sx, sy, sz).setPosition(sx * tx + (1 - sx) * origin.x, sy * ty + (1 - sy) * origin.y, sz * tz + (1 - sz) * origin.z);
}

const inv = new Matrix4();
const fitM = new Matrix4();
const origin = new Vector3();

/**
 * A part's transform under its bone: the fitted part in model space, carried into the bone's own
 * frame by the inverse of its bind frame. At the bind pose the part then sits exactly where it was
 * modeled, and from there it turns with the bone.
 */
export function gearLocal(boneInverse: Matrix4, fit: GearFit | undefined, part: Matrix4, out = new Matrix4()): Matrix4 {
  origin.setFromMatrixPosition(inv.copy(boneInverse).invert());
  return out.multiplyMatrices(boneInverse, fitMatrix(fit, origin, fitM)).multiply(part);
}

// ---- wearing it ----------------------------------------------------------------------------------

export interface WornGear {
  readonly root: Object3D;
  /** The part's own materials, which join the fighter's hit flash. */
  readonly paints: readonly MeshToonMaterial[];
  dispose(): void;
}

/**
 * Masks are drawn after the face (render order 1) and pulled toward the camera in depth, so where a
 * mask's inside lies close to the face card the mask wins and no expression shows through it. -2/-4
 * is a few depth steps: enough for the millimeters between them, too little to lift a mask over the
 * hat brim that sits in front of it.
 */
const MASK_OFFSET = { factor: -2, units: -4 } as const;

const one = new Vector3(1, 1, 1);

/**
 * Bone `name` and the inverse of its bind frame in the model, from the rig's bind skeleton. Not the
 * skin's boneInverses: mesh quantization folds its unpacking transform into those, which put every
 * part a head's height off (the Ronin's Head at y 0.29 instead of 1.00).
 */
function boneOf(glb: GlbFighter, name: string): { bone: Bone; inverse: Matrix4 } | null {
  const i = glb.rig.bones.findIndex((b) => b.name === name);
  if (i < 0) return null;
  const inverse = new Matrix4().compose(glb.rig.bindW.p[i], glb.rig.bindW.q[i], one).invert();
  return { bone: glb.rig.bones[i], inverse };
}

/**
 * Hang part `id` on `glb` (Wanderer file `stem`), shaded like the fighter: toon paint from its
 * vertex colors and the fighter's own ink line, so the hit flash and the thicker struck line reach
 * it too. Null when the kit has no such part or the model has no such bone.
 */
export function wearGear(gear: GearKit, id: string, stem: string, glb: GlbFighter): WornGear | null {
  const info = gear.manifest.parts[id];
  const src = info && gear.gltf.scene.getObjectByName(id);
  const at = info && boneOf(glb, info.bone);
  if (!src || !at) return null;

  gear.gltf.scene.updateMatrixWorld(true);
  const root = src.clone(true) as Group;
  root.name = `gear:${id}`;
  gearLocal(at.inverse, gear.manifest.fit?.[stem]?.[id], src.matrixWorld).decompose(root.position, root.quaternion, root.scale);

  const mask = id.startsWith("mask-");
  const paints: MeshToonMaterial[] = [];
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  for (const m of meshes) {
    const paint = fighterToon("#ffffff");
    if (m.geometry.getAttribute("color")) paint.vertexColors = true;
    else vividColor(paint.color.copy((m.material as MeshStandardMaterial).color));
    if (mask) {
      paint.polygonOffset = true;
      paint.polygonOffsetFactor = MASK_OFFSET.factor;
      paint.polygonOffsetUnits = MASK_OFFSET.units;
      m.renderOrder = 1;
    }
    m.material = paint;
    paints.push(paint);
    const hull = new Mesh(glbHull(m.geometry), glb.outline);
    hull.name = HULL_TAG;
    hull.userData[HULL_TAG] = true;
    hull.raycast = () => {};
    m.add(hull);
  }
  at.bone.add(root);

  return {
    root,
    paints,
    dispose() {
      root.removeFromParent();
      for (const p of paints) p.dispose();
    },
  };
}

// ---- what a head wears ---------------------------------------------------------------------------

/**
 * Headwear that leaves the crown bare, so a Wanderer's crest (a topknot, a forelock, ears) still
 * shows above it. art/blender/characters/gear.py keeps the same list.
 */
const OPEN_TOP: ReadonlySet<string> = new Set(["head-headband"]);

/** What a fighter's head shows: the gear parts to hang, and which of its own head parts stay on. */
export interface HeadLook {
  /** Gear part ids to hang: headwear, a mask and its crown (ears, horns), a back item. */
  readonly parts: readonly string[];
  /** The Wanderer's own hat (`<stem>_hat`: Ronin's kasa, the kunoichi's headband). */
  readonly hat: boolean;
  /** Its crest (`<stem>_crest`: the sumo's topknot, the kabuki forelock, the tanuki's ears). */
  readonly crest: boolean;
  /** Its snout (`<stem>_snout`: the tanuki's muzzle). */
  readonly snout: boolean;
}

/**
 * The head layers for `gear`. A mask and headwear are worn together. Any headwear choice but the
 * Wanderer's own ("Nothing" too) takes its hat off; a piece that covers the crown takes its crest
 * off as well. A mask takes off the hat and the snout (the mask is the face now), and its crown
 * comes off under any headwear piece, which sits where the ears or horns would rise.
 */
export function headLook(gear: Gear | undefined): HeadLook {
  const head = gearIn(gear, "headwear");
  const mask = gearIn(gear, "mask");
  const back = gearIn(gear, "back");
  const piece = head !== GEAR_DEFAULT.headwear && head !== "head-none";
  const masked = mask !== GEAR_DEFAULT.mask;
  const parts = [
    ...(piece ? [head] : []),
    ...(masked ? [mask] : []),
    ...(masked && !piece ? [`${mask}-crown`] : []),
    ...(back !== GEAR_DEFAULT.back ? [back] : []),
  ];
  return { parts, hat: head === GEAR_DEFAULT.headwear && !masked, crest: !piece || OPEN_TOP.has(head), snout: !masked };
}

/** Shows or hides a Wanderer's own head parts (the art's `<stem>_hat`, `_crest`, `_snout` meshes). */
export function showHead(root: Object3D, look: Pick<HeadLook, "hat" | "crest" | "snout">): void {
  root.traverse((o) => {
    if (o.name.endsWith("_hat")) o.visible = look.hat;
    else if (o.name.endsWith("_crest")) o.visible = look.crest;
    else if (o.name.endsWith("_snout")) o.visible = look.snout;
  });
}

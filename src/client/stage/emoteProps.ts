// The props a kabuki freeze brings out of nowhere (poses.ts mie-fan, mie-lion): a folded fan that
// snaps open in the right hand, and the lion's red and white mane on the head. Code-made, a few
// hundred triangles each, built once per fighter and shown only while a clip's `fan` or `mane`
// channel (rig.ts) is up, so they never need a Blender file or a prop slot.
import { BufferGeometry, Euler, Float32BufferAttribute, Group, Matrix4, Vector3, type Material } from "three";
import { PIGMENT } from "./palette";
import { geo, part } from "./parts";

type Paint = (hex: string) => Material;

/** Pleats in the fan: enough that the open fan reads as a fan, few enough to stay a few hundred triangles. */
export const FAN_PLEATS = 10;
/** Each pleat's angle: open, the pleats tile about 126 degrees, a sensu's usual spread. */
const PLEAT = 0.22;
/** The rivet to the paper's inner edge, and to its outer edge, in hand-socket meters. */
const FAN_INNER = 0.05;
const FAN_OUTER = 0.3;
const PLEAT_THICK = 0.006;
/** Each pleat sits this far above the last, so the closed stack never z-fights. */
const PLEAT_STEP = 0.0012;

let pleatGeo: BufferGeometry | null = null;

/** One pleat: a thin slab over an annular sector in the x-z plane, pivoting at the rivet. */
function pleatGeometry(): BufferGeometry {
  if (pleatGeo) return pleatGeo;
  const h = PLEAT / 2;
  const t = PLEAT_THICK / 2;
  const at = (r: number, a: number, y: number) => new Vector3(r * Math.sin(a), y, r * Math.cos(a));
  // Corners: inner/outer radius, left/right edge, top/bottom face.
  const c = (r: number, a: number, y: number) => at(r, a, y);
  const il = [c(FAN_INNER, -h, t), c(FAN_INNER, -h, -t)];
  const ir = [c(FAN_INNER, h, t), c(FAN_INNER, h, -t)];
  const ol = [c(FAN_OUTER, -h, t), c(FAN_OUTER, -h, -t)];
  const or = [c(FAN_OUTER, h, t), c(FAN_OUTER, h, -t)];
  const center = at((FAN_INNER + FAN_OUTER) / 2, 0, 0);
  const pos: number[] = [];
  const n = new Vector3();
  const e1 = new Vector3();
  const e2 = new Vector3();
  const mid = new Vector3();
  // Each quad is wound to face away from the slab's middle, so FrontSide draws every face.
  const quad = (a: Vector3, b: Vector3, cc: Vector3, d: Vector3) => {
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(cc, a));
    mid.copy(a).add(b).add(cc).add(d).multiplyScalar(0.25).sub(center);
    const tri = n.dot(mid) >= 0 ? [a, b, cc, a, cc, d] : [a, cc, b, a, d, cc];
    for (const v of tri) pos.push(v.x, v.y, v.z);
  };
  quad(il[0], ir[0], or[0], ol[0]);
  quad(il[1], ol[1], or[1], ir[1]);
  quad(ol[0], or[0], or[1], ol[1]);
  quad(il[0], il[1], ir[1], ir[0]);
  quad(il[0], ol[0], ol[1], il[1]);
  quad(ir[0], ir[1], or[1], or[0]);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return (pleatGeo = g);
}

export interface EmoteFan {
  readonly root: Group;
  /** The `fan` channel: 0 hidden, 0-1 growing in closed, 1-2 opening. */
  set(fan: number): void;
}

/**
 * The folded fan on the right hand socket. Gold pleats alternate light and deep so the folds read;
 * lacquered guard sticks close it on both sides.
 */
export function buildEmoteFan(paint: Paint): EmoteFan {
  const root = new Group();
  root.name = "emote-fan";
  root.visible = false;
  // Built with its ribs along +z, spreading about y. The mie-fan freeze turns the raised fist so
  // the socket's x points up and its z at the audience: the ribs follow x and the fan opens about
  // z, so its face, not its edge, is what the camera sees.
  const mount = new Group();
  mount.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)));
  root.add(mount);
  const pleats: Group[] = [];
  const g = pleatGeometry();
  for (let i = 0; i < FAN_PLEATS; i++) {
    const p = new Group();
    p.position.y = (i - (FAN_PLEATS - 1) / 2) * PLEAT_STEP;
    part(p, g, paint(i % 2 ? PIGMENT.gold : PIGMENT.goldLight));
    mount.add(p);
    pleats.push(p);
  }
  // The guard sticks ride the outer edges of the end pleats.
  const stick = geo.box(0.014, 0.01, FAN_OUTER + 0.02);
  const lacquer = paint(PIGMENT.sumi);
  for (const [k, side] of [[0, -1], [FAN_PLEATS - 1, 1]] as const) {
    const a = (side * PLEAT) / 2;
    const r = (FAN_OUTER + 0.02) / 2;
    part(pleats[k], stick, lacquer, { pos: [r * Math.sin(a), side * 0.006, r * Math.cos(a)], rot: [0, a, 0] });
  }
  part(mount, geo.cyl(0.014, 0.014, 0.03, 8), paint(PIGMENT.vermilion), { ink: false });
  return {
    root,
    set(fan) {
      const shown = fan > 0.01;
      root.visible = shown;
      if (!shown) return;
      root.scale.setScalar(smooth(Math.min(1, fan)));
      const open = Math.min(1, Math.max(0, fan - 1));
      for (let i = 0; i < FAN_PLEATS; i++) pleats[i].rotation.y = (i - (FAN_PLEATS - 1) / 2) * PLEAT * open;
    },
  };
}

/** One lock of the mane: where it leaves the crown and how it falls. */
interface Strand {
  /** Round the crown from straight behind, radians (+ toward the fighter's left). */
  az: number;
  /** Length, head-joint meters. */
  len: number;
  /** How far it leans out from the head as it falls (0 straight down). */
  out: number;
  red: boolean;
}

/**
 * The renjishi lion's mane: a white mass falling down the back past the shoulders with red locks
 * laid in it, and shorter locks either side of the face. Each lock is a flattened six-sided cone, a
 * broad ribbon tapering to a point, so the mass reads as hair rather than spikes. Lengths are body
 * meters; the roots are measured on the graybox head (crown about 0.29 m over the head joint).
 */
export const MANE_STRANDS: readonly Strand[] = [
  { az: 0, len: 0.9, out: 0.32, red: false },
  { az: 0.32, len: 0.88, out: 0.36, red: true },
  { az: -0.32, len: 0.88, out: 0.36, red: true },
  { az: 0.66, len: 0.83, out: 0.42, red: false },
  { az: -0.66, len: 0.83, out: 0.42, red: false },
  { az: 1.0, len: 0.75, out: 0.48, red: true },
  { az: -1.0, len: 0.75, out: 0.48, red: true },
  { az: 1.34, len: 0.62, out: 0.5, red: false },
  { az: -1.34, len: 0.62, out: 0.5, red: false },
  { az: 1.68, len: 0.47, out: 0.46, red: true },
  { az: -1.68, len: 0.47, out: 0.46, red: true },
];
/** A lock's half-width round the crown and half-depth off the head, at its root. */
const STRAND_W = 0.1;
const STRAND_D = 0.045;
/** Where the locks root: a ring just under the crown, behind the face. */
const ROOT_Y = 0.22;
const ROOT_R = 0.12;

export interface EmoteMane {
  readonly root: Group;
  /** The `mane` channel: 0 hidden, 1 full. */
  set(mane: number): void;
}

/**
 * The mane, in the head joint's frame (+y up the neck, +z where the face looks). `head` is the head's
 * size against the graybox's: the roots, the crown and the locks' width grow with it, the lengths
 * do not, so a big Blender head wears the same fall of hair.
 */
export function buildEmoteMane(paint: Paint, head = 1): EmoteMane {
  const root = new Group();
  root.name = "emote-mane";
  root.visible = false;
  const white = paint(PIGMENT.washi);
  const red = paint(PIGMENT.vermilion);
  const along = new Vector3();
  const round = new Vector3();
  const off = new Vector3();
  const m = new Matrix4();
  const e = new Euler();
  // Wider locks on a bigger head, but less than in proportion: they would merge into one sheet.
  const wide = Math.pow(head, 0.7);
  for (const s of MANE_STRANDS) {
    const ox = Math.sin(s.az);
    const oz = -Math.cos(s.az);
    // The cone's apex (+y) is the lock's tip, so +y runs down the lock; its flat width lies round
    // the crown and its thin depth points off the head.
    along.set(ox * s.out, -1, oz * s.out).normalize();
    round.set(-oz, 0, ox);
    off.crossVectors(round, along).normalize();
    round.crossVectors(along, off);
    e.setFromRotationMatrix(m.makeBasis(round, along, off));
    part(root, geo.cone(STRAND_W, s.len, 6), s.red ? red : white, {
      pos: [ox * ROOT_R * head + (along.x * s.len) / 2, ROOT_Y * head + (along.y * s.len) / 2, oz * ROOT_R * head + (along.z * s.len) / 2],
      rot: [e.x, e.y, e.z],
      scale: [wide, 1, (wide * STRAND_D) / STRAND_W],
    });
  }
  // The crown of the wig over the locks' roots, and a red band across the brow.
  part(root, geo.sphere(0.135, 10, 6), white, { pos: [0, 0.24 * head, -0.03 * head], scale: [1.12 * head, 0.78 * head, 1.15 * head] });
  part(root, geo.box(0.2, 0.035, 0.03), red, { pos: [0, 0.27 * head, 0.1 * head], rot: [-0.35, 0, 0], scale: [head, head, head], ink: false });
  return {
    root,
    set(mane) {
      const shown = mane > 0.01;
      root.visible = shown;
      if (shown) root.scale.setScalar(smooth(Math.min(1, mane)));
    },
  };
}

/** Grows in fast and settles, so a prop appearing reads as a flourish, not a linear zoom. */
function smooth(x: number): number {
  return x * x * (3 - 2 * x);
}

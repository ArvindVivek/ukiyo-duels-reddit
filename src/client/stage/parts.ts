// Graybox building blocks: memoised primitive geometries and a one-liner to place a painted,
// ink-outlined part. Geometries are shared by every fighter, prop and arena piece (they are small
// and never disposed), so rebuilding a fighter on a Wanderer swap allocates only meshes.
import {
  BoxGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Mesh,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { addOutline } from "./toon";

const cache = new Map<string, BufferGeometry>();
function memo(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}

const r = (n: number) => Math.round(n * 1000) / 1000;

/** Low-poly primitives: segment counts are kept as low as a toon read allows. */
export const geo = {
  box: (w: number, h: number, d: number) => memo(`box${r(w)},${r(h)},${r(d)}`, () => new BoxGeometry(w, h, d)),
  /** A capsule of total length `len` (caps included) along y, centerd. */
  capsule: (radius: number, len: number, radial = 8) =>
    memo(`cap${r(radius)},${r(len)},${radial}`, () => new CapsuleGeometry(radius, Math.max(0.001, len - 2 * radius), 3, radial)),
  cyl: (top: number, bottom: number, h: number, radial = 8, open = false) =>
    memo(`cyl${r(top)},${r(bottom)},${r(h)},${radial},${open}`, () => new CylinderGeometry(top, bottom, h, radial, 1, open)),
  cone: (radius: number, h: number, radial = 10) => memo(`cone${r(radius)},${r(h)},${radial}`, () => new ConeGeometry(radius, h, radial)),
  sphere: (radius: number, w = 10, h = 7) => memo(`sph${r(radius)},${w},${h}`, () => new SphereGeometry(radius, w, h)),
  /** The upper half of a sphere (a hair cap, a hood). */
  dome: (radius: number, w = 10, h = 5) =>
    memo(`dome${r(radius)},${w},${h}`, () => new SphereGeometry(radius, w, h, 0, Math.PI * 2, 0, Math.PI / 2)),
  torus: (radius: number, tube: number, radial = 5, tubular = 14, arc = Math.PI * 2) =>
    memo(`tor${r(radius)},${r(tube)},${radial},${tubular},${r(arc)}`, () => new TorusGeometry(radius, tube, radial, tubular, arc)),
  gem: (radius: number) => memo(`gem${r(radius)}`, () => new OctahedronGeometry(radius, 0)),
};

export interface PartOptions {
  pos?: readonly [number, number, number];
  rot?: readonly [number, number, number];
  scale?: readonly [number, number, number];
  /** Ink outline (default true). Tiny details (eyes, pips) skip it. */
  ink?: boolean;
}

/** Place a mesh of `geometry` in `material` under `parent`, outlined unless told not to. */
export function part(parent: Object3D, geometry: BufferGeometry, material: Material, o: PartOptions = {}): Mesh {
  const m = new Mesh(geometry, material);
  if (o.pos) m.position.set(o.pos[0], o.pos[1], o.pos[2]);
  if (o.rot) m.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
  if (o.scale) m.scale.set(o.scale[0], o.scale[1], o.scale[2]);
  if (o.ink !== false) addOutline(m);
  parent.add(m);
  return m;
}

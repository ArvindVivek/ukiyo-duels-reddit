// Loads the Blender exports in public/assets (meshopt-compressed .glb) and restyles them for the
// stage: every material named '<mesh>:<role>' carries extras {pigment, shade, ink} from the export
// script (art/blender/common), and is swapped for our toon material with an ink hull, so a Blender
// part shades exactly like a graybox part. Loading is async and cached; callers keep drawing their
// graybox until a model is ready, so a slow network never leaves the stage empty.
import { Color, Mesh, MeshBasicMaterial, type BufferAttribute, type BufferGeometry, type InterleavedBufferAttribute, type Material, type Object3D } from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { vivid, vividRgb } from "./palette";
import { addOutline } from "./toon";

export type Shade = "matte" | "lacquer" | "metal" | "glow";

export interface RoleStyle {
  pigment: string;
  shade: Shade;
  ink: boolean;
}

let loader: GLTFLoader | null = null;
const cache = new Map<string, Promise<GLTF>>();
const ready = new Map<string, GLTF>();

/** Node tests build the stage without a network: there, every model stays its graybox. */
export const CAN_LOAD = typeof window !== "undefined";

/** Every model file and manifest still on its way, so the duel can hold its loader until they are in. */
const inflight = new Set<Promise<unknown>>();

/** Count `p` as a stage load in flight until it settles. Returns `p`. */
export function trackLoad<T>(p: Promise<T>): Promise<T> {
  inflight.add(p);
  const done = () => void inflight.delete(p);
  p.then(done, done);
  return p;
}

/**
 * Resolves once no stage load is in flight, including loads a settling one starts (a manifest, then
 * its model): it waits a short beat after each round and checks again.
 */
export async function loadsSettled(): Promise<void> {
  for (;;) {
    await Promise.allSettled([...inflight]);
    await new Promise((done) => setTimeout(done, 30));
    if (inflight.size === 0) return;
  }
}

/** The parsed file at `url`, fetched once per page. A failed load rejects (callers keep the graybox). */
export function loadGlb(url: string): Promise<GLTF> {
  let p = cache.get(url);
  if (!p) {
    loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    p = trackLoad(
      loader.loadAsync(url).then((g) => {
        liftVertexColors(g.scene);
        ready.set(url, g);
        return g;
      }),
    );
    // A failed fetch may be retried by a later caller (a flaky connection, not a missing file).
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

/**
 * The flat albedo the Blender files paint into COLOR_0 (fighters, gear), lifted once as the file
 * loads, as toonMaterial lifts a pigment (palette.ts vivid). Copies share the lifted attribute.
 */
export function liftVertexColors(root: Object3D): void {
  const seen = new Set<BufferGeometry>();
  root.traverse((o) => {
    const g = (o as Mesh).geometry as BufferGeometry | undefined;
    if (!(o as Mesh).isMesh || !g || seen.has(g)) return;
    seen.add(g);
    const a = g.getAttribute("color") as BufferAttribute | InterleavedBufferAttribute | undefined;
    if (!a) return;
    const c = new Color();
    for (let i = 0; i < a.count; i++) {
      c.setRGB(a.getX(i), a.getY(i), a.getZ(i)).convertLinearToSRGB();
      c.setRGB(...vividRgb(c.r, c.g, c.b)).convertSRGBToLinear();
      a.setXYZ(i, c.r, c.g, c.b);
    }
    a.needsUpdate = true;
  });
}

/** The file at `url` if it has already loaded, else null (and the load is started). */
export function glbNow(url: string): GLTF | null {
  const g = ready.get(url);
  if (g || !CAN_LOAD) return g ?? null;
  loadGlb(url).catch((e) => console.warn("[stage] model failed to load", url, e));
  return null;
}

/** The '<role>' half of a '<mesh>:<role>' material name. */
export function roleOf(material: Material): string {
  const i = material.name.indexOf(":");
  return i < 0 ? material.name : material.name.slice(i + 1);
}

/** The style the export wrote on a material, or null for a material it did not style. */
export function styleOf(material: Material): RoleStyle | null {
  const x = material.userData as Partial<RoleStyle>;
  return typeof x.pigment === "string" ? { pigment: x.pigment, shade: x.shade ?? "matte", ink: x.ink !== false } : null;
}

/**
 * Swap every styled material under `root` for `paint(pigment)` (a toon material), add ink hulls to
 * the inked parts, and return the materials it made. `recolor` maps a role to another pigment (a
 * card's variant of a shared mesh). Glow parts stay unlit so lantern paper reads as lit from inside.
 * `coat` may claim a lit role outright (a gear finish, finish.ts), ahead of the recolor.
 */
export function restyle(
  root: Object3D,
  paint: (hex: string) => Material,
  recolor: Readonly<Record<string, string>> = {},
  coat?: (role: string) => Material | null,
): void {
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  for (const m of meshes) {
    const src = m.material as Material;
    const style = styleOf(src);
    if (!style) continue;
    const role = roleOf(src);
    const hex = recolor[role] ?? style.pigment;
    m.material = style.shade === "glow" ? glowMaterial(hex) : (coat?.(role) ?? paint(hex));
    // The export's role outlives the swapped material, so a worn copy can drop parts (fighterModel's dou sides).
    m.userData.role = role;
    if (style.ink) addOutline(m);
  }
}

const glows = new Map<string, MeshBasicMaterial>();
function glowMaterial(hex: string): MeshBasicMaterial {
  let m = glows.get(hex);
  if (!m) glows.set(hex, (m = new MeshBasicMaterial({ color: new Color(vivid(hex)), fog: true })));
  return m;
}

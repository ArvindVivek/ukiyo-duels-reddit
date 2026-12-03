// Toon-ramp shading and inverted-hull ink outlines (docs/design/LOOK.md §6: polished, saturated toys).
// Builds three.js objects but never touches WebGL, so the builders run (and are counted) in node tests.
import {
  BackSide,
  BufferGeometry,
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  MeshToonMaterial,
  RedFormat,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  type Object3D,
} from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PIGMENT, vivid } from "./palette";

/**
 * The sun's share across a surface, by where its normal faces (0 straight away, 1 straight at it):
 * shadow, mid and lit bands with soft shoulders, sampled with linear filtering. Hard texel steps
 * (the old three-texel ramp) traced every polygon's edge across a curved body; a 0.07-wide shoulder
 * follows the interpolated normal, so the band edges sweep smoothly while the toy still reads in
 * three tones. The shadow band is low (0.3) because the sky light fills it.
 */
const RAMP_SIZE = 64;
const RAMP_SHADOW = 0.3;
const RAMP_BANDS: readonly (readonly [at: number, value: number])[] = [
  [0.44, 0.72],
  [0.62, 1],
];
const RAMP_SOFT = 0.07;

/** The ramp's value at `x` (0-1 across the light), as the texture stores it. */
export function rampAt(x: number): number {
  let v = RAMP_SHADOW;
  let prev = RAMP_SHADOW;
  for (const [at, value] of RAMP_BANDS) {
    const t = Math.min(1, Math.max(0, (x - at + RAMP_SOFT / 2) / RAMP_SOFT));
    v += (value - prev) * t * t * (3 - 2 * t);
    prev = value;
  }
  return v;
}

let ramp: DataTexture | null = null;
export function toonRamp(): DataTexture {
  if (ramp) return ramp;
  const data = Uint8Array.from({ length: RAMP_SIZE }, (_, i) => Math.round(rampAt((i + 0.5) / RAMP_SIZE) * 255));
  ramp = new DataTexture(data, RAMP_SIZE, 1, RedFormat);
  ramp.minFilter = LinearFilter;
  ramp.magFilter = LinearFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}

/**
 * A toon material in one pigment, lifted (palette.ts vivid). Fighters get their own (they flash on
 * a hit); scenery shares. The pigment as given rides on userData, so a copy is never lifted twice.
 */
export function toonMaterial(hex: string): MeshToonMaterial {
  const m = new MeshToonMaterial({ color: new Color(vivid(hex)), gradientMap: toonRamp() });
  m.userData.pigment = hex;
  return m;
}

/**
 * The fighters' share of the light. Scenery takes the sky light at full (it fills the shadow band so
 * a far bank never goes to mud); on a fighter it is cut to 0.85 so the bands separate and the figure
 * reads round: lit, mid and shadow at about 1, 0.82 and 0.58 of the albedo.
 */
export const FIGHTER_FILL = 0.85;
export const FIGHTER_SUN = 1;
/**
 * The fighters' rim: past RIM_FROM-RIM_TO of grazing (1 - n.v) the surface turns toward a light tint
 * of its own color, by up to RIM (more on the top of a form than under it). Mixed toward the tint,
 * never added, so a white robe's edge stays under the bloom threshold and only effects glow.
 */
const RIM_FROM = 0.55;
const RIM_TO = 0.8;
const RIM = 0.55;
const RIM_TINT = 0.6;

/** fighterToon's shader edit, for fighter materials that add edits of their own (dye.ts). */
export function sculpt(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
    reflectedLight.indirectDiffuse *= ${FIGHTER_FILL.toFixed(3)};
    reflectedLight.directDiffuse *= ${FIGHTER_SUN.toFixed(3)};`,
    )
    .replace(
      "#include <opaque_fragment>",
      `float rimEdge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
    float rimK = smoothstep(${RIM_FROM.toFixed(3)}, ${RIM_TO.toFixed(3)}, rimEdge) * (0.6 + 0.4 * smoothstep(-0.5, 0.5, normal.y)) * ${RIM.toFixed(3)};
    vec3 rimTint = mix(diffuseColor.rgb, vec3(1.0), ${RIM_TINT.toFixed(3)});
    outgoingLight = mix(outgoingLight, max(outgoingLight, rimTint), rimK);
    #include <opaque_fragment>`,
    );
}

/** A fighter's toon material: its own (it flashes on a hit), shaded with more contrast than scenery. */
export function fighterToon(hex: string): MeshToonMaterial {
  const m = toonMaterial(hex);
  m.onBeforeCompile = sculpt;
  // Every fighter material compiles the same edit, so they all share one program.
  m.customProgramCacheKey = () => "fighterToon";
  return m;
}

// ---- the side view's foreground cut -----------------------------------------------------------------

/**
 * The side view (StageView "side") films level with the fighters from off the +x side, like a
 * fighting game, so the near railing, its lanterns and any fence on that side would cross their legs.
 * Scenery past FOREGROUND_X on that side, standing above the deck's arch along the bridge, is not
 * drawn there, and nor are its ink hulls, so the cut deck edge reads as a clean line. 1.84 clears the
 * curb (from 1.87) and the end posts' caps (from 1.84) while the planks (to 1.9) keep their edge; the
 * far fighter's box reaches only 1.05. Fighters and the far prints use their own materials and never cut.
 */
export const FOREGROUND_X = 1.84;
/** No cut: far past anything on the stage (a uniform, so not Infinity). */
export const NO_CUT = 1e5;
/** The cut's x, shared by every scenery shader; the runtime sets it from the view. */
export const foregroundCut = { value: NO_CUT };
/** arena.ts deckY: the arch's half span and crown. The cut starts DECK_LIFT over it, under the posts (0.09). */
const DECK_SPAN = 12;
const DECK_CROWN = 0.6;
const DECK_LIFT = 0.05;
/** Off the bridge the cut stops: the banks past its ends stay whole. */
const CUT_LEN = DECK_SPAN;

/** Whether the side view's cut hides a world point (the shaders' test, for the tests). */
export function inForegroundCut(x: number, y: number, z: number, cutX = FOREGROUND_X): boolean {
  const floor = Math.max(DECK_CROWN * (1 - (z / DECK_SPAN) ** 2), 0.1) + DECK_LIFT;
  return x > cutX && Math.abs(z) < CUT_LEN && y > floor;
}

const f = (n: number) => n.toFixed(4);
const CUT_PARS = /* glsl */ `
  uniform float uCutX;
  varying vec3 vCutPos;
`;
const CUT_TEST = /* glsl */ `
  if (vCutPos.x > uCutX && abs(vCutPos.z) < ${f(CUT_LEN)} &&
      vCutPos.y > max(${f(DECK_CROWN)} * (1.0 - vCutPos.z * vCutPos.z / ${f(DECK_SPAN * DECK_SPAN)}), 0.1) + ${f(DECK_LIFT)}) discard;
`;

/** Adds the cut to a built-in material's shaders: the world position out of the vertex stage, the test first in the fragment. */
function withCut(shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }> }) {
  shader.uniforms.uCutX = foregroundCut;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nvarying vec3 vCutPos;`)
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>
    vec4 cutPos = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      cutPos = instanceMatrix * cutPos;
    #endif
    vCutPos = (modelMatrix * cutPos).xyz;`,
    );
  shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>${CUT_PARS}`).replace("void main() {", `void main() {${CUT_TEST}`);
}

const shared = new Map<string, MeshToonMaterial>();
/**
 * Scenery's toon material in one pigment, shared and open to the side view's cut. `cut` false is for
 * the land itself (arena.ts dressArena), which may rise past the deck on that side: cut, it left a hole.
 */
export function sharedToon(hex: string, cut = true): MeshToonMaterial {
  const key = cut ? hex : `${hex} whole`;
  let m = shared.get(key);
  if (!m) {
    shared.set(key, (m = toonMaterial(hex)));
    if (cut) {
      m.onBeforeCompile = withCut;
      m.customProgramCacheKey = () => "sceneToon";
    }
  }
  return m;
}

// ---- outlines ---------------------------------------------------------------------------------------

const OUTLINE_VERT = /* glsl */ `
  uniform float uWidth;
  #include <common>
  #include <fog_pars_vertex>
  varying vec3 vCutPos;
  void main() {
    vCutPos = (modelMatrix * vec4(position, 1.0)).xyz;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    // Grow with depth, so a line is about the same width in pixels near and far.
    mvPosition.xyz += n * uWidth * clamp(-mvPosition.z, 1.5, 40.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const OUTLINE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  #include <common>
  #include <fog_pars_fragment>
  ${CUT_PARS}
  void main() {
    ${CUT_TEST}
    gl_FragColor = vec4(uColor, 1.0);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/**
 * Line width as a fraction of view depth: about 2 CSS px at the fighters on a phone. A thin, even key
 * line reads as a polished toy; the old 3 px line read as a heavy woodblock stroke.
 */
export const OUTLINE_WIDTH = 0.0022;

let outlineMat: ShaderMaterial | null = null;
export function outlineMaterial(): ShaderMaterial {
  if (outlineMat) return outlineMat;
  outlineMat = new ShaderMaterial({
    // The cut's uniform joins after the merge, which would clone it.
    uniforms: { ...UniformsUtils.merge([UniformsLib.fog, { uWidth: { value: OUTLINE_WIDTH }, uColor: { value: new Color(PIGMENT.sumi) } }]), uCutX: foregroundCut },
    vertexShader: OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
    side: BackSide,
    fog: true,
  });
  return outlineMat;
}

/**
 * A fighter's own outline: a quarter wider than the scenery's, so the figures lift off the set, and
 * outside the fog so the far fighter keeps a true dark line (fogged, it went gray against the haze). Its own material because a hit
 * thickens it for a moment; the caller disposes it.
 */
export const FIGHTER_OUTLINE_WIDTH = OUTLINE_WIDTH * 1.25;
export function fighterOutline(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uWidth: { value: FIGHTER_OUTLINE_WIDTH }, uColor: { value: new Color(PIGMENT.sumi) }, uCutX: { value: NO_CUT } },
    vertexShader: OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
    side: BackSide,
    fog: false,
  });
}

/** Point every ink hull under `root` at `material` (a fighter's or prop's own outline). */
export function setOutline(root: Object3D, material: ShaderMaterial) {
  root.traverse((o) => {
    if (o.userData[HULL_TAG]) (o as Mesh).material = material;
  });
}

/** Smooth normals across every edge, so a box's hull has no cracks at its corners. */
const hullCache = new WeakMap<BufferGeometry, BufferGeometry>();
function hullOf(g: BufferGeometry): BufferGeometry {
  let h = hullCache.get(g);
  if (!h) {
    h = toCreasedNormals(g, Math.PI);
    hullCache.set(g, h);
  }
  return h;
}

/** Marks a mesh as an ink hull, so triangle budgets can count art and outlines apart. */
export const HULL_TAG = "inkHull";

/** Give `mesh` an ink outline: a back-facing, normal-pushed copy of itself as a child. */
export function addOutline(mesh: Mesh): Mesh {
  const hull = new Mesh(hullOf(mesh.geometry), outlineMaterial());
  hull.name = HULL_TAG;
  hull.userData[HULL_TAG] = true;
  hull.raycast = () => {};
  mesh.add(hull);
  return hull;
}

/** Triangles under `root`, split into art and ink hulls. */
export function countTriangles(root: Object3D, visibleOnly = false): { art: number; hull: number } {
  let art = 0;
  let hull = 0;
  root.traverse((o) => {
    if (visibleOnly && !isShown(o)) return;
    const m = o as Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    const tris = (g.index ? g.index.count : g.getAttribute("position").count) / 3;
    if (m.userData[HULL_TAG]) hull += tris;
    else art += tris;
  });
  return { art, hull };
}

function isShown(o: Object3D): boolean {
  for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

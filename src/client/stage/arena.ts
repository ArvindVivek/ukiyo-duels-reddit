// The arenas, one per province of the Road (client/arenas.ts): ten stretches of Hiroshige's Tokaido
// around the same play surface, from the arched wooden bridge at Nihonbashi to Kyoto's Sanjo Bridge.
// Each is a Blender diorama (art/blender/arena, public/assets/arenas/<id>.glb) drawn under its own
// sky, fog, light and kasumi bands from LOOKS below; a cheap graybox in the province's colors stands
// in until the file loads, and stays if it fails. Builds three.js objects but never touches WebGL, so
// every arena's triangle budget and lane are tested in node.
import {
  BackSide,
  Box3,
  BufferGeometry,
  Color,
  DoubleSide,
  Fog,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
} from "three";
import type { ArenaId, Quality } from "./contracts";
import { PIGMENT as P, vivid } from "./palette";
import { geo, part } from "./parts";
import { CAN_LOAD, loadGlb, restyle } from "./glb";
import { HULL_TAG, sharedToon } from "./toon";

// ---- the deck -----------------------------------------------------------------------------------------

/** Half the bridge's length along z, and the crown's height over its ends. */
const SPAN = 12;
const CROWN = 0.6;
/** Half the deck's width (x), and where the railings stand. */
export const DECK_HALF_WIDTH = 1.9;
const RAIL_X = 2.0;
/** The river's surface, below the deck (Nihonbashi's; LOOKS sets each arena's own). */
export const WATER_Y = -2.4;
/** The far bank, where the bridge lands. */
const FAR_BANK_Z = -10.5;
/** Where the play surface ends toward the camera. */
const DECK_END_Z = 9;
/** Scene fog: washi haze that swallows the far bank into the print's paper (Nihonbashi's). */
export const FOG = { color: P.washi, near: 16, far: 95 } as const;

/** Height of the deck's walking surface at `z` (the bridge arches, crown at z = 0). */
export function deckY(z: number): number {
  const u = z / SPAN;
  return CROWN * (1 - u * u);
}

/** The deck's pitch at `z` (radians, positive rising toward +z). */
function deckPitch(z: number): number {
  return Math.atan((-2 * CROWN * z) / (SPAN * SPAN));
}

/**
 * The provinces' own light: each color belongs to one arena's hour and sky and is used nowhere
 * else, so it lives here beside the look that uses it rather than in the shared palette. The Blender
 * sets (art/blender/arena/sets) paint with the same values.
 */
const TINT = {
  // Hakone: a clear mountain noon, cedar shade.
  hakoneTop: "#2f6f9e",
  hakoneMid: "#8fc0d8",
  hakoneLow: "#e8efe6",
  hakoneFog: "#cfdcd2",
  hakoneGround: "#4a5a3a",
  hakoneSun: "#fff4dc",
  hakoneSlab: "#8f8a7c",
  hakoneSlabDark: "#6f6b62",
  hakoneMoss: "#5d7a45",
  cedar: "#2f4a35",
  // Mishima: morning mist, the color drained to grays.
  mishimaTop: "#7d8f96",
  mishimaMid: "#b9c4c2",
  mishimaLow: "#e6e8e0",
  mishimaFog: "#dfe3dc",
  mishimaGround: "#5c6460",
  mishimaGravel: "#a9a28d",
  mishimaGravelDark: "#8a8473",
  mishimaShade: "#8d958f",
  // Fuji (Hara): a bright morning over flooded fields.
  fujiTop: "#2a5d9f",
  fujiMid: "#7fb2dc",
  fujiLow: "#f4ead2",
  fujiFog: "#e9e2c8",
  fujiGround: "#5a6b3a",
  fujiSun: "#fff6e0",
  paddyDeep: "#4f7f8f",
  paddyLight: "#a9cbd0",
  paddyFoam: "#e8f0ea",
  causeway: "#b89a68",
  causewayDark: "#a68858",
  dike: "#7d9a4a",
  fujiRock: "#33467e",
  // Oi: a bright ford, braided Prussian-blue channels over gravel.
  oiTop: "#3f6d96",
  oiMid: "#a9c2cf",
  oiLow: "#f1e8d4",
  oiFog: "#d8dcd2",
  oiGround: "#4a4438",
  oiSun: "#fff0d6",
  // Prussian blue, the river of the prints, not a muddy teal: the deepest value in the frame.
  oiDeep: "#1d4e78",
  oiLight: "#3c80aa",
  oiFoam: "#f2efe6",
  gravel: "#998a6e",
  gravelDark: "#7d6f58",
  ridge: "#6d86a3",
  // Okazaki: a warm afternoon on the Yahagi bridge, weathered gray wood.
  okazakiTop: "#3d6c93",
  okazakiMid: "#9cbfd6",
  okazakiLow: "#f6e3bd",
  okazakiFog: "#efe0c0",
  okazakiGround: "#5c574f",
  okazakiSun: "#ffe8c0",
  okazakiDeep: "#2f5d6e",
  okazakiLight: "#6c98a4",
  okazakiFoam: "#f3ead6",
  woodGray: "#8a8478",
  woodGrayDark: "#5c574f",
  // Miya: a bright harbor at low tide, granite, copper-green shrine roofs.
  miyaTop: "#2d6fa3",
  miyaMid: "#8cc3d9",
  miyaLow: "#f3ecd6",
  miyaFog: "#e3ead9",
  miyaGround: "#4c5a5c",
  miyaSun: "#fff8e8",
  miyaDeep: "#1f5a6a",
  miyaLight: "#5f9fa5",
  miyaFoam: "#f4f1e6",
  granite: "#a7a49c",
  graniteDark: "#8e8b83",
  copper: "#5e9c8a",
  // Kuwana: dusk at the ferry landing.
  kuwanaTop: "#2f2a55",
  kuwanaMid: "#d0705a",
  kuwanaLow: "#f3c58a",
  kuwanaFog: "#e2a684",
  kuwanaSky: "#f6c79a",
  kuwanaGround: "#3a2f4f",
  kuwanaSun: "#ffb070",
  kuwanaDeep: "#2c2c4f",
  kuwanaLight: "#b0687a",
  kuwanaFoam: "#f6d9a8",
  plankDusk: "#9a7058",
  plankDuskDark: "#6e4c3c",
  // Biwa: moonlight on the lake.
  biwaTop: "#0f1630",
  biwaMid: "#24345e",
  biwaLow: "#4c5e8a",
  biwaFog: "#2a3a62",
  biwaSky: "#9fb4e0",
  biwaGround: "#1b2440",
  biwaSun: "#c9d6ff",
  biwaDeep: "#0d1730",
  biwaLight: "#2f4f80",
  biwaFoam: "#cfd8ea",
  moonStone: "#7f8aa6",
  moonStoneDark: "#68728e",
  moon: "#f4ecc8",
  firefly: "#d9f07a",
  // Kyoto: a spring evening on the Kamo, cherry in bloom.
  kyotoTop: "#5a6fa8",
  kyotoMid: "#f0b98a",
  kyotoLow: "#fbe7c3",
  kyotoFog: "#f5dcc0",
  kyotoGround: "#6b3a3a",
  kyotoSun: "#ffd9a0",
  kyotoDeep: "#3d6f7a",
  kyotoLight: "#8fbcb8",
  kyotoFoam: "#f7efe0",
  petal: "#f7c6d0",
} as const;

// ---- shaders ------------------------------------------------------------------------------------------

/** Bokashi sky: a Prussian band printed at the top, graded down into washi at the horizon. */
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uLow;
varying vec3 vDir;
void main() {
  float y = vDir.y;
  // The bokashi band: Prussian blue pressed down close to the horizon, so even the low framing
  // of the wide shot shows it across the top of the frame.
  vec3 c = mix(uLow, uMid, smoothstep(0.0, 0.08, y));
  c = mix(c, uTop, smoothstep(0.07, 0.19, y));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}
`;

/** Fuji: indigo flanks fading into mist at the foot, a ragged snow cap, cut flat like a block print. */
const FUJI_VERT = /* glsl */ `
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FUJI_FRAG = /* glsl */ `
uniform vec3 uRock;
uniform vec3 uSnow;
uniform vec3 uMist;
varying vec3 vPos;
void main() {
  float a = atan(vPos.z, vPos.x);
  float line = 0.62 + 0.05 * sin(a * 9.0) + 0.03 * sin(a * 23.0 + 1.0);
  vec3 c = vPos.y > line ? uSnow : uRock;
  // Shade one flank a block darker, as the print's second impression.
  c *= vPos.x > 0.0 ? 1.0 : 0.82;
  c = mix(uMist, c, smoothstep(0.02, 0.4, vPos.y));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * A kasumi mist band: a long slip of washi with a crisp, gently waving top edge, fading out below
 * and dissolving at both ends (rounded caps read as a UI pill, not a print).
 */
const BAND_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const BAND_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAspect;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float along = abs(p.x) / (uAspect * 0.5);
  float top = 0.4 + 0.05 * sin(p.x * 0.9 + uAspect);
  float a = 1.0 - smoothstep(top - 0.03, top, p.y);
  a *= smoothstep(-0.5, 0.18, p.y);
  a *= 1.0 - smoothstep(0.55, 1.0, along);
  if (a * uAlpha < 0.01) discard;
  gl_FragColor = vec4(uColor, a * uAlpha);
  #include <colorspace_fragment>
}
`;

/** The river: Prussian water with drifting comb-line wave crests, as in Hiroshige's prints. */
const WATER_VERT = /* glsl */ `
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const WATER_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uLight;
uniform vec3 uFoam;
varying vec3 vWorld;
#include <fog_pars_fragment>
void main() {
  vec2 p = vWorld.xz;
  float flow = uTime * 0.25;
  // Rows of scalloped crests running across the river (along x), drifting downstream.
  float row = p.y * 1.1 + sin(p.x * 0.35 + flow) * 0.6;
  float cell = fract(row);
  float scallop = abs(sin((p.x * 0.9 - flow * 2.0) + floor(row) * 1.7));
  float crest = smoothstep(0.06, 0.0, abs(cell - 0.5 - 0.25 * scallop)) * step(0.55, scallop);
  vec3 c = mix(uDeep, uLight, 0.35 + 0.35 * sin(p.y * 0.4 + p.x * 0.1));
  c = mix(c, uFoam, crest * 0.8);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/** A soft sumi blot under a fighter: cheap contact shadow, no shadow maps. */
const BLOB_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.3, 1.0, r)) * uAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;

/** Every color the arena's own shaders draw, lifted like a pigment (palette.ts vivid). */
const linearColor = (hex: string) => new Color(vivid(hex));


// ---- looks ------------------------------------------------------------------------------------------

/** The sky light and the sun, tinted to the arena's hour (runtime.ts sets its two lights from it). */
export interface ArenaLight {
  sky: string;
  ground: string;
  hemi: number;
  sun: string;
  sunIntensity: number;
}

/** The stage-drawn water sheet: its height, the WATER_FRAG colors, and its center and depth along z. */
interface WaterLook {
  y: number;
  deep: string;
  light: string;
  foam: string;
  z: number;
  depth: number;
}

/** The graybox Fuji: FUJI_FRAG's colors and the lathe's placement. */
interface FujiLook {
  pos: readonly [number, number, number];
  scale: readonly [number, number, number];
  rock: string;
  snow: string;
  mist: string;
}

/** A kasumi band: color, width, height, opacity, position, drift (m/s); `high` leaves it out at low. */
type Band = readonly [color: string, w: number, h: number, alpha: number, x: number, y: number, z: number, speed: number, high?: boolean];
/** A graybox block, unlit by ink: color, size, center. */
type Block = readonly [color: string, w: number, h: number, d: number, x: number, y: number, z: number];

/** Idle motion on a named node of the Blender file (the manifest's `motion`). */
interface Motion {
  node: string;
  /** bob: rises and falls (a moored boat); sway: rocks side to side about its origin (a banner). */
  kind: "bob" | "sway";
  amp: number;
  speed: number;
  phase?: number;
  /** A bob's roll about the node's origin, in radians: only for nodes whose origin is their keel. */
  roll?: number;
}

/** Small things drifting through the air, drawn by the stage (one instanced mesh, never solid). */
interface Drift {
  kind: "petals" | "fireflies" | "geese";
  color: string;
  count: number;
}

/** The stand-in before the file loads: the province's palette on the same deck. */
interface Graybox {
  /** The walking surface, cut every `len` along z in two alternating colors. */
  surface: { len: number; colors: readonly [string, string] };
  rail: { post: string; rail: string; cap: string } | null;
  /** Pier posts under a bridge, in this color. */
  piers: string | null;
  /** Land either side of the path (|x| > RAIL_X), just under the deck's ends. */
  ground: string | null;
  blocks: readonly Block[];
  fuji: FujiLook | null;
  /** Anything more the graybox draws (Nihonbashi's kura and lanterns). */
  dress?: (root: Group, quality: Quality) => void;
}

interface ArenaLook {
  sky: readonly [top: string, mid: string, low: string];
  fog: { color: string; near: number; far: number };
  light: ArenaLight;
  water: WaterLook | null;
  bands: readonly Band[];
  /** Nodes of the Blender file drawn flat: unlit and clear of the fog, the print's far blocks. */
  flat: readonly string[];
  /** Flat nodes with no foot to fade into the mist (a moon and its road of light on the water). */
  footless?: readonly string[];
  /** Detail the low quality tier leaves out. */
  lowSkip: readonly string[];
  motion: readonly Motion[];
  drift: Drift | null;
  graybox: Graybox;
}

/** Nodes of the Blender file the stage draws itself: the sky and water keep their shaders. */
const SHADER_NODES = ["sky", "water"];
/** Names of the parts that are never solid: the fighters' lane may pass through them. */
export const ARENA_UNSOLID = new Set(["sky", "water", "mist", "drift", HULL_TAG]);

/** Nihonbashi's sun and sky light, the stage's first look (the others are tinted from it). */
const DAWN: ArenaLight = { sky: P.frost, ground: P.wood, hemi: 1.9, sun: P.white, sunIntensity: 1.5 };
/** The river sheet under a bridge: from the far bank out past the near end. */
const RIVER = { z: FAR_BANK_Z + 30 - 0.5, depth: 60 } as const;
/** The wide water of a lake or a bay, out to the fog. */
const OPEN_WATER = { z: -30, depth: 160 } as const;

const PLANK_DECK = { surface: { len: 0.5, colors: [P.woodPale, P.wood] }, piers: P.woodDark } as const;

/** Tall dark blocks either side of a path: a graybox avenue of trees. */
function avenue(color: string, x: number, h: number, z0: number, z1: number, step: number): Block[] {
  const out: Block[] = [];
  for (let z = z0, i = 0; z < z1; z += step, i++) {
    const dx = (i % 3) * 0.6;
    out.push([color, 0.9, h, 0.9, -x - dx, h / 2, z], [color, 0.9, h, 0.9, x + dx, h / 2, z + step / 2]);
  }
  return out;
}

/** A graybox torii across the path at `z`: two pillars, the tie beam and the dark lintel. */
function toriiBlocks(pillar: string, top: string, x: number, z: number, w: number, h: number): Block[] {
  return [
    [pillar, 0.5, h, 0.5, x - w / 2, h / 2, z],
    [pillar, 0.5, h, 0.5, x + w / 2, h / 2, z],
    [pillar, w + 1.2, 0.3, 0.4, x, h * 0.78, z],
    [top, w + 2.2, 0.45, 0.7, x, h + 0.2, z],
  ];
}

export const LOOKS: Record<ArenaId, ArenaLook> = {
  nihonbashi: {
    sky: [P.prussian, P.prussianLight, P.washi],
    fog: FOG,
    light: DAWN,
    water: { y: WATER_Y, deep: P.prussianDeep, light: P.prussianLight, foam: P.washi, ...RIVER },
    // One across Fuji's foot, others over the far bank and high in the sky.
    bands: [
      [P.washi, 70, 5, 0.95, 10, 1.5, -80, 0.15],
      [P.white, 40, 3, 0.8, -26, 6, -70, 0.25],
      [P.washi, 46, 2.6, 0.9, 6, 0.4, -34, 0.3],
      [P.washiShade, 30, 2.2, 0.55, -14, 2.6, -40, 0.35],
      [P.white, 36, 3.4, 0.75, 30, 16, -90, 0.12, true],
      [P.washi, 26, 2.2, 0.7, -32, 20, -100, 0.1, true],
    ],
    flat: ["fuji"],
    lowSkip: ["river-foam", "boats"],
    motion: [{ node: "boats", kind: "bob", amp: 0.035, speed: 1.1 }],
    drift: null,
    graybox: {
      ...PLANK_DECK,
      rail: { post: P.woodDark, rail: P.wood, cap: P.bronze },
      ground: null,
      blocks: [],
      fuji: { pos: [16, -4, -95], scale: [26, 20, 26], rock: P.indigo, snow: P.white, mist: P.washi },
      dress: (root, quality) => {
        buildFarBank(root, quality);
        for (const x of [-RAIL_X, RAIL_X]) for (const z of [3.6, -3.6]) lantern(root, x, z);
      },
    },
  },
  hakone: {
    sky: [TINT.hakoneTop, TINT.hakoneMid, TINT.hakoneLow],
    fog: { color: TINT.hakoneFog, near: 14, far: 80 },
    light: { sky: TINT.hakoneLow, ground: TINT.hakoneGround, hemi: 1.8, sun: TINT.hakoneSun, sunIntensity: 1.5 },
    water: null,
    bands: [
      [TINT.hakoneLow, 60, 4, 0.9, -8, 4, -52, 0.18],
      [P.white, 36, 2.6, 0.75, 14, 9, -64, 0.24],
      [TINT.hakoneFog, 40, 2.2, 0.8, 4, 1.2, -26, 0.3],
      [P.white, 30, 3, 0.7, -24, 18, -90, 0.12, true],
    ],
    flat: ["ridges"],
    lowSkip: ["undergrowth", "travelers"],
    motion: [],
    drift: null,
    graybox: {
      surface: { len: 0.7, colors: [TINT.hakoneSlab, TINT.hakoneSlabDark] },
      rail: null,
      piers: null,
      ground: TINT.hakoneMoss,
      blocks: [...avenue(TINT.cedar, 4.6, 16, -40, 8, 6), [TINT.hakoneGround, 60, 22, 8, -40, 6, -70], [TINT.cedar, 50, 14, 8, 36, 4, -60]],
      fuji: null,
    },
  },
  mishima: {
    sky: [TINT.mishimaTop, TINT.mishimaMid, TINT.mishimaLow],
    // The fog starts past the fighters (near 13, not 9) and the fill is lower, so the approach keeps its
    // value under them while the torii and the hall still dissolve.
    fog: { color: TINT.mishimaFog, near: 13, far: 46 },
    light: { sky: TINT.mishimaLow, ground: TINT.mishimaGround, hemi: 1.6, sun: P.white, sunIntensity: 1.15 },
    water: null,
    // Mist low across the shrine's approach, thick enough to swallow the far trees' feet.
    bands: [
      [TINT.mishimaLow, 40, 2.4, 0.9, -6, 0.6, -18, 0.22],
      [P.white, 30, 2, 0.75, 10, 2.4, -24, 0.3],
      [TINT.mishimaFog, 50, 3.6, 0.85, 0, 1.4, -32, 0.16],
      [P.white, 34, 2.4, 0.6, -18, 6, -40, 0.2, true],
    ],
    flat: ["grove"],
    lowSkip: ["grove", "travelers"],
    motion: [],
    drift: null,
    graybox: {
      surface: { len: 0.8, colors: [TINT.mishimaGravel, TINT.mishimaGravelDark] },
      rail: null,
      piers: null,
      ground: TINT.mishimaShade,
      blocks: [...toriiBlocks(P.vermilion, P.sumi, 0, -14, 6.4, 6.5), ...avenue(TINT.mishimaShade, 6.5, 12, -36, 6, 7)],
      fuji: null,
    },
  },
  fuji: {
    sky: [TINT.fujiTop, TINT.fujiMid, TINT.fujiLow],
    fog: { color: TINT.fujiFog, near: 20, far: 120 },
    light: { sky: TINT.fujiLow, ground: TINT.fujiGround, hemi: 1.9, sun: TINT.fujiSun, sunIntensity: 1.55 },
    water: { y: -0.5, deep: TINT.paddyDeep, light: TINT.paddyLight, foam: TINT.paddyFoam, ...OPEN_WATER },
    bands: [
      [TINT.fujiLow, 90, 5, 0.95, -6, 0.5, -96, 0.12],
      [P.white, 50, 3, 0.8, 22, 6, -84, 0.2],
      [TINT.fujiFog, 50, 2, 0.85, -10, 0.2, -40, 0.26],
      [P.white, 40, 3, 0.7, -30, 18, -110, 0.1, true],
    ],
    flat: ["fuji", "hills"],
    lowSkip: ["rice", "travelers"],
    motion: [],
    drift: { kind: "geese", color: P.sumiSoft, count: 9 },
    graybox: {
      surface: { len: 0.9, colors: [TINT.causeway, TINT.causewayDark] },
      rail: null,
      piers: null,
      ground: null,
      blocks: [-14, -22, -31, -42].flatMap((z) => [[TINT.dike, 140, 0.5, 0.7, 0, -0.3, z] as Block]),
      fuji: { pos: [-5, -6, -110], scale: [36, 22, 36], rock: TINT.fujiRock, snow: P.white, mist: TINT.fujiLow },
    },
  },
  oi: {
    sky: [TINT.oiTop, TINT.oiMid, TINT.oiLow],
    fog: { color: TINT.oiFog, near: 20, far: 95 },
    // Less fill and a stronger warm sun: the 1.85 fill flattened the gravel to one beige.
    light: { sky: TINT.oiLow, ground: TINT.oiGround, hemi: 1.45, sun: TINT.oiSun, sunIntensity: 1.7 },
    water: { y: -0.35, deep: TINT.oiDeep, light: TINT.oiLight, foam: TINT.oiFoam, ...OPEN_WATER },
    bands: [
      [TINT.oiLow, 90, 3.2, 0.75, 0, 3.4, -84, 0.14],
      [P.white, 50, 2.4, 0.7, -20, 7.5, -102, 0.22],
      [TINT.oiFog, 44, 1.4, 0.7, 12, 0.2, -44, 0.28],
      [P.white, 30, 2.6, 0.65, 26, 14, -90, 0.1, true],
    ],
    flat: ["ridges", "farbank"],
    lowSkip: ["shoals", "travelers"],
    motion: [0, 1, 2, 3].map((i) => ({ node: `porters-${i}`, kind: "bob" as const, amp: 0.025, speed: 2.6, phase: i * 1.7 })),
    drift: null,
    graybox: {
      surface: { len: 0.6, colors: [TINT.gravel, TINT.gravelDark] },
      rail: null,
      piers: null,
      ground: null,
      blocks: [
        [TINT.gravel, 8, 0.4, 70, 0, -0.42, -12],
        [TINT.ridge, 160, 12, 2, 0, 1, -95],
      ],
      fuji: null,
    },
  },
  okazaki: {
    sky: [TINT.okazakiTop, TINT.okazakiMid, TINT.okazakiLow],
    // Far at 130 m, not 100: at 100 the river past the sandbars fogged to a sand-colored band.
    fog: { color: TINT.okazakiFog, near: 18, far: 130 },
    light: { sky: TINT.okazakiLow, ground: TINT.okazakiGround, hemi: 1.9, sun: TINT.okazakiSun, sunIntensity: 1.5 },
    water: { y: WATER_Y, deep: TINT.okazakiDeep, light: TINT.okazakiLight, foam: TINT.okazakiFoam, ...OPEN_WATER },
    bands: [
      // A thin white kasumi across the town: the old sand-toned band at ground level read as a beach.
      [P.white, 90, 1.5, 0.45, 0, 2.3, -88, 0.15],
      [P.white, 40, 2.4, 0.7, 40, 9, -128, 0.22],
      [TINT.okazakiFog, 50, 1.2, 0.5, 14, -1.6, -50, 0.28],
      [P.white, 34, 3, 0.7, 30, 16, -90, 0.1, true],
    ],
    flat: ["hills"],
    // The dyke stands on open water: a foot fade washed it and the field above into a pale band.
    footless: ["hills"],
    lowSkip: ["procession", "river-foam"],
    motion: [],
    drift: null,
    graybox: {
      surface: { len: 0.5, colors: [TINT.woodGray, TINT.woodGrayDark] },
      rail: { post: TINT.woodGrayDark, rail: TINT.woodGray, cap: TINT.woodGrayDark },
      piers: TINT.woodGrayDark,
      ground: null,
      blocks: [
        [TINT.woodGray, 4, 0.3, 50, 0, 0, -36],
        [TINT.okazakiGround, 40, 8, 20, -32, 2, -60],
        [P.white, 6, 5, 5, -30, 8.5, -60],
        [P.sumiSoft, 7, 1.2, 6, -30, 11.6, -60],
      ],
      fuji: null,
    },
  },
  miya: {
    sky: [TINT.miyaTop, TINT.miyaMid, TINT.miyaLow],
    fog: { color: TINT.miyaFog, near: 18, far: 100 },
    light: { sky: TINT.miyaLow, ground: TINT.miyaGround, hemi: 1.9, sun: TINT.miyaSun, sunIntensity: 1.5 },
    water: { y: -1.6, deep: TINT.miyaDeep, light: TINT.miyaLight, foam: TINT.miyaFoam, ...OPEN_WATER },
    bands: [
      [TINT.miyaLow, 80, 4, 0.9, 0, 0.4, -70, 0.14],
      [P.white, 44, 2.6, 0.8, 18, 6, -66, 0.22],
      [TINT.miyaFog, 36, 1.6, 0.7, -26, -0.6, -50, 0.3],
      [P.white, 30, 3, 0.65, -30, 16, -92, 0.1, true],
    ],
    flat: ["far-shore"],
    lowSkip: ["mudflat", "nets"],
    motion: [0, 1, 2].map((i) => ({ node: `moored-${i}`, kind: "bob" as const, amp: 0.04, speed: 0.9, phase: i * 2.1 })),
    drift: null,
    graybox: {
      surface: { len: 0.9, colors: [TINT.granite, TINT.graniteDark] },
      rail: null,
      piers: null,
      ground: null,
      blocks: [
        [TINT.granite, 4.4, 2, 24, 0, -1, -1],
        [TINT.miyaGround, 120, 3, 30, 0, -0.5, -32],
        ...toriiBlocks(P.vermilion, P.sumi, -9, -16, 4.6, 6),
        [TINT.copper, 10, 2, 7, 6, 3.5, -26],
      ],
      fuji: null,
    },
  },
  kuwana: {
    sky: [TINT.kuwanaTop, TINT.kuwanaMid, TINT.kuwanaLow],
    fog: { color: TINT.kuwanaFog, near: 14, far: 80 },
    light: { sky: TINT.kuwanaSky, ground: TINT.kuwanaGround, hemi: 1.8, sun: TINT.kuwanaSun, sunIntensity: 1.4 },
    water: { y: -1.4, deep: TINT.kuwanaDeep, light: TINT.kuwanaLight, foam: TINT.kuwanaFoam, ...OPEN_WATER },
    bands: [
      [TINT.kuwanaLow, 70, 3, 0.8, 8, 1, -64, 0.14],
      [TINT.kuwanaMid, 40, 2, 0.6, -20, 7, -70, 0.2],
      [TINT.kuwanaFog, 40, 1.6, 0.7, 14, -0.6, -30, 0.26],
      [TINT.kuwanaLow, 30, 2.4, 0.5, 28, 15, -90, 0.1, true],
    ],
    flat: ["far-shore"],
    lowSkip: ["waves", "cargo"],
    motion: [
      { node: "ferry-0", kind: "bob", amp: 0.07, speed: 0.8 },
      { node: "ferry-1", kind: "bob", amp: 0.06, speed: 0.7, phase: 2 },
      { node: "ferry-2", kind: "bob", amp: 0.05, speed: 0.9, phase: 4 },
    ],
    drift: null,
    graybox: {
      surface: { len: 0.45, colors: [TINT.plankDusk, TINT.plankDuskDark] },
      rail: null,
      piers: TINT.plankDuskDark,
      ground: null,
      blocks: [
        [P.stone, 30, 4, 6, -20, 0.6, -22],
        [P.white, 5, 4, 4, -16, 4.6, -24],
        [TINT.kuwanaGround, 6, 5, 1, 7, 1.5, -6],
        [TINT.kuwanaGround, 6, 5, 1, -7, 1.5, -2],
      ],
      fuji: null,
    },
  },
  biwa: {
    sky: [TINT.biwaTop, TINT.biwaMid, TINT.biwaLow],
    fog: { color: TINT.biwaFog, near: 14, far: 80 },
    // A dimmer fill than the day arenas' so the moonlit causeway sits under the moon's road in value.
    light: { sky: TINT.biwaSky, ground: TINT.biwaGround, hemi: 1.4, sun: TINT.biwaSun, sunIntensity: 1.2 },
    water: { y: -0.8, deep: TINT.biwaDeep, light: TINT.biwaLight, foam: TINT.biwaFoam, ...OPEN_WATER },
    bands: [
      [TINT.biwaLow, 70, 2.6, 0.55, 0, 0.4, -60, 0.12],
      [TINT.biwaMid, 40, 2, 0.5, 20, 6, -70, 0.18],
      [TINT.biwaFog, 40, 1.4, 0.6, -12, -0.2, -28, 0.22],
      [TINT.biwaLow, 30, 2, 0.4, -28, 14, -90, 0.1, true],
    ],
    flat: ["moon", "far-shore"],
    footless: ["moon"],
    lowSkip: ["reeds", "shore-stones"],
    motion: [{ node: "boat", kind: "bob", amp: 0.03, speed: 0.8 }],
    drift: { kind: "fireflies", color: TINT.firefly, count: 36 },
    graybox: {
      surface: { len: 0.8, colors: [TINT.moonStone, TINT.moonStoneDark] },
      rail: null,
      piers: null,
      ground: TINT.biwaGround,
      blocks: [
        [TINT.moon, 5, 5, 0.2, 22, 8, -100],
        [P.pine, 7, 2, 5, -6, 4.5, -6],
      ],
      fuji: null,
    },
  },
  kyoto: {
    sky: [TINT.kyotoTop, TINT.kyotoMid, TINT.kyotoLow],
    fog: { color: TINT.kyotoFog, near: 18, far: 100 },
    light: { sky: TINT.kyotoLow, ground: TINT.kyotoGround, hemi: 1.9, sun: TINT.kyotoSun, sunIntensity: 1.5 },
    water: { y: WATER_Y, deep: TINT.kyotoDeep, light: TINT.kyotoLight, foam: TINT.kyotoFoam, ...RIVER },
    bands: [
      [TINT.kyotoLow, 70, 4, 0.9, -6, 3, -60, 0.15],
      [P.white, 40, 2.6, 0.8, 22, 9, -70, 0.22],
      [TINT.kyotoFog, 46, 2.4, 0.85, 8, 0.6, -32, 0.28],
      [TINT.kyotoLow, 30, 3, 0.6, -28, 18, -95, 0.1, true],
    ],
    flat: ["higashiyama"],
    lowSkip: ["river-foam", "blossom-far"],
    motion: [],
    drift: { kind: "petals", color: TINT.petal, count: 70 },
    graybox: {
      surface: PLANK_DECK.surface,
      rail: { post: P.vermilion, rail: P.vermilion, cap: P.gold },
      piers: P.stone,
      ground: null,
      blocks: [
        [TINT.kyotoGround, 160, 14, 10, 0, 2, -70],
        [P.vermilionDeep, 2.4, 12, 2.4, 14, 9, -60],
      ],
      fuji: null,
    },
  },
};

// ---- builders ---------------------------------------------------------------------------------------

function buildSky(look: ArenaLook): Mesh {
  const [top, mid, low] = look.sky;
  const m = new Mesh(
    new SphereGeometry(140, 24, 12),
    new ShaderMaterial({
      // Already lifted (stageLook brightSky).
      uniforms: { uTop: { value: new Color(top) }, uMid: { value: new Color(mid) }, uLow: { value: new Color(low) } },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  m.name = "sky";
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

function buildFuji(f: FujiLook): Mesh {
  // A concave profile: steep near the top, spreading wide at the foot.
  const pts: Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const y = i / 10;
    const r = 0.06 + 1.6 * Math.pow(1 - y, 2.1);
    pts.push(new Vector2(r, y));
  }
  pts.push(new Vector2(0, 1));
  const m = new Mesh(
    new LatheGeometry(pts, 28),
    new ShaderMaterial({
      uniforms: { uRock: { value: linearColor(f.rock) }, uSnow: { value: linearColor(f.snow) }, uMist: { value: linearColor(f.mist) } },
      vertexShader: FUJI_VERT,
      fragmentShader: FUJI_FRAG,
      fog: false,
      depthWrite: false,
    }),
  );
  m.name = "fuji";
  m.scale.set(f.scale[0], f.scale[1], f.scale[2]);
  m.position.set(f.pos[0], f.pos[1], f.pos[2]);
  m.renderOrder = -9;
  return m;
}

function band(color: string, w: number, h: number, alpha: number): Mesh {
  const m = new Mesh(
    new PlaneGeometry(w, h),
    new ShaderMaterial({
      uniforms: { uColor: { value: linearColor(color) }, uAspect: { value: w / h }, uAlpha: { value: alpha } },
      vertexShader: BAND_VERT,
      fragmentShader: BAND_FRAG,
      transparent: true,
      depthWrite: false,
      fog: false,
    }),
  );
  m.name = "mist";
  return m;
}

/** The walking surface, tilted to the arch, with railings and piers where the arena has them. */
function buildDeck(root: Object3D, g: Graybox): void {
  const deck = new Group();
  deck.name = "deck";
  root.add(deck);
  const [a, b] = g.surface.colors.map((c) => sharedToon(c));
  const len = g.surface.len;
  for (let z = FAR_BANK_Z + len / 2; z - len / 2 < DECK_END_Z; z += len) {
    const i = Math.round(z / len);
    part(deck, geo.box(DECK_HALF_WIDTH * 2, 0.12, len - 0.02), i % 3 === 0 ? a : b, {
      pos: [0, deckY(z) - 0.06, z],
      rot: [-deckPitch(z), 0, 0],
      ink: i % 2 === 0,
    });
  }
  if (g.rail) {
    const post = sharedToon(g.rail.post);
    const rail = sharedToon(g.rail.rail);
    const cap = sharedToon(g.rail.cap);
    // The stringers under the planks and the edge beams the railings stand on.
    for (const x of [-RAIL_X, RAIL_X]) {
      for (let z = FAR_BANK_Z + 1; z < DECK_END_Z; z += 2) {
        part(deck, geo.box(0.16, 0.22, 2.02), post, { pos: [x, deckY(z) - 0.12, z], rot: [-deckPitch(z), 0, 0] });
      }
    }
    // Railings: posts with caps, a top rail and a mid rail between each pair.
    const step = 1.6;
    for (const x of [-RAIL_X, RAIL_X]) {
      let prev: number | null = null;
      for (let z = FAR_BANK_Z + 0.4; z < DECK_END_Z; z += step) {
        const y = deckY(z);
        part(deck, geo.box(0.14, 0.95, 0.14), post, { pos: [x, y + 0.47, z] });
        part(deck, geo.sphere(0.1, 8, 6), cap, { pos: [x, y + 1.02, z], scale: [1, 1.25, 1] });
        part(deck, geo.cone(0.035, 0.12, 6), cap, { pos: [x, y + 1.17, z], ink: false });
        if (prev !== null) {
          const mz = (prev + z) / 2;
          const my = deckY(mz);
          const pitch = Math.atan((deckY(z) - deckY(prev)) / step);
          part(deck, geo.box(0.1, 0.08, step), rail, { pos: [x, my + 0.86, mz], rot: [-pitch, 0, 0] });
          part(deck, geo.box(0.06, 0.06, step), rail, { pos: [x, my + 0.45, mz], rot: [-pitch, 0, 0], ink: false });
        }
        prev = z;
      }
    }
  }
  if (g.piers) {
    const post = sharedToon(g.piers);
    for (const z of [-7, -2.5, 2.5, 7]) {
      const top = deckY(z) - 0.2;
      for (const x of [-1.4, 0, 1.4]) {
        const h = top - WATER_Y + 0.4;
        part(deck, geo.cyl(0.14, 0.17, h, 8), post, { pos: [x, top - h / 2, z] });
      }
      part(deck, geo.box(DECK_HALF_WIDTH * 2 + 0.4, 0.18, 0.24), post, { pos: [0, top - 0.25, z] });
    }
  }
}

/** Land either side of the path, and the arena's far blocks. */
function buildGrounds(root: Object3D, g: Graybox): void {
  const land = new Group();
  land.name = "land";
  root.add(land);
  if (g.ground) {
    // Tops a hand under the deck's lowest end, so the path stands proud of the land.
    const m = sharedToon(g.ground);
    for (const s of [-1, 1]) part(land, geo.box(80, 1, 110), m, { pos: [s * (RAIL_X + 40), -0.45, -35], ink: false });
  }
  for (const [color, w, h, d, x, y, z] of g.blocks) part(land, geo.box(w, h, d), sharedToon(color), { pos: [x, y, z], ink: false });
}

/** A red chochin lantern on a post just outboard of the railing, its arm reaching out over the water. */
function lantern(root: Object3D, x: number, z: number): void {
  const g = new Group();
  g.name = "lantern";
  const y = deckY(z);
  const out = Math.sign(x);
  // Matches the Blender lantern (kit.py rail_lantern): the paper hangs clear of the lane.
  g.position.set(x + out * 0.2, y, z);
  root.add(g);
  part(g, geo.box(0.08, 1.9, 0.08), sharedToon(P.woodDark), { pos: [0, 0.95, 0] });
  part(g, geo.box(0.42, 0.06, 0.06), sharedToon(P.woodDark), { pos: [out * 0.2, 1.86, 0] });
  const body = part(g, geo.sphere(0.2, 10, 8), sharedToon(P.vermilion), { pos: [out * 0.36, 1.5, 0], scale: [1, 1.35, 1] });
  part(g, geo.cyl(0.12, 0.12, 0.06, 10), sharedToon(P.sumi), { pos: [body.position.x, 1.78, 0], ink: false });
  part(g, geo.cyl(0.12, 0.12, 0.06, 10), sharedToon(P.sumi), { pos: [body.position.x, 1.22, 0], ink: false });
  part(g, geo.box(0.02, 0.14, 0.02), sharedToon(P.sumi), { pos: [body.position.x, 1.88 - 0.07, 0], ink: false });
}

/** Nihonbashi's far bank: a stone embankment, rows of white-walled kura with dark tiled roofs. */
function buildFarBank(root: Object3D, quality: Quality): void {
  const bank = new Group();
  bank.name = "far-bank";
  root.add(bank);
  const stone = sharedToon(P.stone);
  part(bank, geo.box(160, 2.6, 6), stone, { pos: [0, WATER_Y + 1.2, FAR_BANK_Z - 3], ink: false });
  part(bank, geo.box(160, 0.1, 0.4), sharedToon(P.ash), { pos: [0, WATER_Y + 2.5, FAR_BANK_Z - 0.2], ink: false });
  const wall = sharedToon(P.white);
  const roof = sharedToon(P.sumiSoft);
  const base = sharedToon(P.sumi);
  const rows = quality === "low" ? 2 : 3;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let r = 0; r < rows; r++) {
    const z = FAR_BANK_Z - 6 - r * 8;
    for (let x = -46; x < 46; x += 4.2 + rnd() * 2) {
      // Keep the view up the bridge open, so the sky and Fuji sit at the end of it.
      if (Math.abs(x) < 5 - r) continue;
      const w = 2.6 + rnd() * 1.6;
      const h = 1.3 + rnd() * 1.1;
      const d = 2.6;
      const k = new Group();
      k.position.set(x, WATER_Y + 2.5, z - rnd() * 1.5);
      bank.add(k);
      part(k, geo.box(w, h, d), wall, { pos: [0, h / 2, 0], ink: r === 0 });
      part(k, geo.box(w + 0.05, 0.4, d + 0.05), base, { pos: [0, 0.2, 0], ink: false });
      // A gabled roof: a three-sided cylinder turned so its axis runs along the ridge (x) and one
      // edge points up. Unit prism: apex +1, eaves -0.5, half-depth 0.866.
      const roofH = 0.75;
      part(k, geo.cyl(1, 1, 1, 3), roof, {
        pos: [0, h + (roofH / 1.5) * 0.5, 0],
        rot: [-Math.PI / 2, 0, Math.PI / 2],
        scale: [(d + 0.5) / 1.732, w + 0.4, roofH / 1.5],
        ink: r === 0,
      });
    }
  }
  // Willows and pines on the bank: dark dabs, as a print's last block.
  for (let i = 0; i < 9; i++) {
    const x = -30 + i * 7.5 + rnd() * 3;
    if (Math.abs(x) < 4) continue;
    part(bank, geo.sphere(0.9, 8, 6), sharedToon(P.pine), { pos: [x, WATER_Y + 3.2 + rnd() * 0.6, FAR_BANK_Z - 2.2], scale: [1.4, 0.75, 1], ink: false });
  }
}

function buildWater(w: WaterLook, fog: ArenaLook["fog"]): Mesh {
  const m = new Mesh(
    new PlaneGeometry(240, w.depth, 1, 1),
    new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: linearColor(w.deep) },
        uLight: { value: linearColor(w.light) },
        uFoam: { value: linearColor(w.foam) },
        fogColor: { value: new Color(fog.color) },
        fogNear: { value: fog.near },
        fogFar: { value: fog.far },
      },
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      fog: true,
    }),
  );
  m.name = "water";
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, w.y, w.z);
  return m;
}

/** A soft contact shadow; the runtime keeps it under its fighter. */
export function buildBlobShadow(): Mesh {
  const m = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      uniforms: { uColor: { value: linearColor(P.sumi) }, uAlpha: { value: 0.32 } },
      vertexShader: BAND_VERT,
      fragmentShader: BLOB_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
      side: DoubleSide,
    }),
  );
  m.name = "blob-shadow";
  m.rotation.x = -Math.PI / 2;
  m.scale.set(1.1, 1.1, 1);
  m.renderOrder = 1;
  return m;
}

// ---- drift: petals, fireflies, geese --------------------------------------------------------------

interface DriftMesh {
  mesh: InstancedMesh;
  update(t: number, dt: number): void;
}

const tmp = new Object3D();

function buildDrift(d: Drift, quality: Quality): DriftMesh {
  const n = quality === "low" ? Math.ceil(d.count / 2) : d.count;
  const geometry =
    d.kind === "petals" ? new PlaneGeometry(0.1, 0.07) : d.kind === "fireflies" ? new IcosahedronGeometry(0.035, 0) : new IcosahedronGeometry(0.4, 0);
  const mesh = new InstancedMesh(geometry, new MeshBasicMaterial({ color: linearColor(d.color), side: DoubleSide, fog: d.kind !== "geese" }), n);
  mesh.name = "drift";
  mesh.frustumCulled = false;
  let seed = 101;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const seeds = Array.from({ length: n }, () => [rnd(), rnd(), rnd(), rnd()] as const);
  const place = (i: number, x: number, y: number, z: number, rx: number, ry: number, sx: number, sy: number, sz: number) => {
    tmp.position.set(x, y, z);
    tmp.rotation.set(rx, ry, 0);
    tmp.scale.set(sx, sy, sz);
    tmp.updateMatrix();
    mesh.setMatrixAt(i, tmp.matrix);
  };
  const update = (t: number) => {
    for (let i = 0; i < n; i++) {
      const [a, b, c, e] = seeds[i];
      if (d.kind === "petals") {
        // Blossom falling slantwise on a light wind, fluttering; each wraps round its own column.
        const fall = 0.28 + 0.2 * a;
        const y = 6.5 - ((t * fall + b * 6.5) % 6.5);
        const x = -9 + ((c * 18 + t * 0.35 + Math.sin(t * 1.3 + e * 9) * 0.4) % 18);
        const z = -14 + e * 22 + Math.sin(t * 0.9 + a * 7) * 0.5;
        place(i, x, y, z, t * (1.5 + a * 2) + b * 6, t * (1 + c) + e, 1, 1, 1);
      } else if (d.kind === "fireflies") {
        // Out over the grass and the water either side of the path, wandering, glowing on and off.
        const side = i % 2 === 0 ? -1 : 1;
        const x = side * (2.6 + a * 7) + Math.sin(t * 0.4 + b * 9) * 0.6;
        const y = 0.3 + c * 2.2 + Math.sin(t * 0.7 + e * 7) * 0.25;
        const z = -12 + e * 20 + Math.cos(t * 0.35 + a * 5) * 0.8;
        const s = Math.max(0, Math.sin(t * (0.9 + b) + c * 12)) ** 2;
        place(i, x, y, z, 0, 0, s, s, s);
      } else {
        // A skein of geese crossing the sky in a V, beating slowly, one pass every minute or so.
        const k = i - (n - 1) / 2;
        const x = -70 + ((t * 2.2) % 140) - Math.abs(k) * 1.6;
        const y = 18 + k * 0.9 + Math.sin(t * 0.5) * 0.4;
        const z = -60 + Math.abs(k) * 1.2;
        const flap = 0.6 + 0.4 * Math.sin(t * 5 + i);
        place(i, x, y, z, 0, 0, 2.4, 0.18 * flap, 0.5);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { mesh, update };
}

// ---- the arena --------------------------------------------------------------------------------------

export interface Arena {
  root: Group;
  fog: Fog;
  light: ArenaLight;
  /** Move the water, the mist, the drift and the boats. `t` is seconds of world time, `dt` this frame's share. */
  update(t: number, dt: number): void;
  dispose(): void;
}

/** The Blender build of an arena (art/blender/arena); the graybox stands in until it loads. */
export function arenaUrl(id: ArenaId): string {
  return `/assets/arenas/${id}.glb`;
}

interface Mover {
  obj: Object3D;
  y: number;
  rz: number;
  m: Motion;
}

/**
 * The stage's air (docs/design/LOOK.md §6: almost no fog, rich color). The LOOKS keep each arena's
 * hand-set hour; the stage draws it clearer: the haze starts and ends FOG_REACH times further out (the
 * far bank keeps its color, the farthest hills still settle into the sky), and the mist bands print
 * at MIST_ALPHA of their strength, so they read as a few soft wisps instead of a beige wash.
 */
const FOG_REACH = 2.2;
const MIST_ALPHA = 0.45;
/**
 * The sky light whitened by FILL_WHITE toward white: a tinted fill colored the whole scene (washi's
 * beige pulled every blue and green toward brown), white keeps each pigment true. It fills at
 * FILL_SHARE of the look's strength and the sun shines SUN_SHARE stronger, so lit and shadow sides
 * part (about 1 to 0.63 on scenery, was 1 to 0.74) and forms read round.
 */
const FILL_WHITE = 0.5;
const FILL_SHARE = 0.8;
const SUN_SHARE = 1.15;
/** The sky's colors, a step brighter than a pigment's lift (value ^ SKY_VALUE): a bold, clear sky, not a dusk. */
const SKY_VALUE = 0.8;
/**
 * The horizon is the sky's own mid color, paled to the look's low lightness (at most HORIZON_LIGHT)
 * and at least HORIZON_SAT saturated: a clear blue under a day sky, peach under a dusk one. The
 * prints' washi ground there read as a cream stripe across every side view. The fog takes the same
 * color, so the farthest hills settle into the sky rather than into paper. Both are sRGB, as the
 * screen shows them: in three's linear HSL the same 0.84 came out near-white (about 0.92 on screen).
 */
const HORIZON_LIGHT = 0.78;
const HORIZON_SAT = 0.55;

/** A look as the stage draws it: clearer air and truer light (above). */
export function stageLook(look: ArenaLook): ArenaLook {
  const [top, mid, low] = look.sky;
  const horizon = horizonOf(mid, low);
  return {
    ...look,
    sky: [brightSky(top), brightSky(mid), horizon],
    fog: { color: horizon, near: look.fog.near * FOG_REACH, far: look.fog.far * FOG_REACH },
    bands: look.bands.map(([c, w, h, alpha, ...rest]): Band => [c, w, h, alpha * MIST_ALPHA, ...rest]),
    light: stageLight(look.light),
  };
}

/** An arena's light as the stage shines it (FILL_WHITE above); the ground bounce takes half the sky's hue. */
export function stageLight(l: ArenaLight): ArenaLight {
  const mix = (a: string, b: string, t: number) => `#${new Color(a).lerp(new Color(b), t).getHexString()}`;
  return {
    sky: mix(l.sky, P.white, FILL_WHITE),
    ground: mix(l.ground, l.sky, 0.5),
    hemi: l.hemi * FILL_SHARE,
    sun: l.sun,
    sunIntensity: l.sunIntensity * SUN_SHARE,
  };
}

/** The light before an arena mounts and on Home's dais: the plain hour every arena's light starts from. */
export const DAWN_LIGHT = stageLight(DAWN);

function brightSky(hex: string): string {
  const c = new Color(vivid(hex));
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return `#${c.setHSL(hsl.h, hsl.s, Math.pow(hsl.l, SKY_VALUE)).getHexString()}`;
}

/** The horizon from the sky's mid and low colors (HORIZON_LIGHT above). */
function horizonOf(mid: string, low: string): string {
  const m = { h: 0, s: 0, l: 0 };
  const l = { h: 0, s: 0, l: 0 };
  new Color(brightSky(mid)).getHSL(m, SRGBColorSpace);
  new Color(brightSky(low)).getHSL(l, SRGBColorSpace);
  const horizon = new Color().setHSL(m.h, Math.max(m.s, HORIZON_SAT), Math.min(l.l, HORIZON_LIGHT), SRGBColorSpace);
  return `#${horizon.getHexString()}`;
}

export function buildArena(id: ArenaId, quality: Quality): Arena {
  const look = stageLook(LOOKS[id]);
  const root = new Group();
  root.name = `arena:${id}`;
  root.add(buildSky(look));

  const water = look.water ? buildWater(look.water, look.fog) : null;
  if (water) root.add(water);
  const graybox = new Group();
  graybox.name = "graybox";
  root.add(graybox);
  const g = look.graybox;
  if (g.fuji) graybox.add(buildFuji(g.fuji));
  buildDeck(graybox, g);
  buildGrounds(graybox, g);
  g.dress?.(graybox, quality);

  const movers: Mover[] = [];
  let disposed = false;
  if (CAN_LOAD) {
    loadGlb(arenaUrl(id))
      .then((gltf) => {
        if (disposed) return;
        const scene = dressArena(gltf.scene.clone(true), look, quality);
        for (const m of look.motion) {
          const obj = scene.getObjectByName(m.node);
          if (obj) movers.push({ obj, y: obj.position.y, rz: obj.rotation.z, m });
        }
        root.add(scene);
        graybox.removeFromParent();
      })
      .catch((e) => console.warn(`[stage] arena ${id} failed to load; keeping the graybox`, e));
  }

  const bands: { mesh: Mesh; speed: number; span: number; x0: number }[] = [];
  for (const [color, w, h, alpha, x, y, z, speed, high] of look.bands) {
    if (high && quality === "low") continue;
    const m = band(color, w, h, alpha);
    m.position.set(x, y, z);
    m.renderOrder = -8;
    root.add(m);
    bands.push({ mesh: m, speed, span: 80, x0: x });
  }
  const drift = look.drift ? buildDrift(look.drift, quality) : null;
  if (drift) root.add(drift.mesh);

  const fog = new Fog(look.fog.color, look.fog.near, look.fog.far);
  const waterUniforms = water ? (water.material as ShaderMaterial).uniforms : null;

  return {
    root,
    fog,
    light: look.light,
    update(t, dt) {
      if (waterUniforms) waterUniforms.uTime.value = t;
      for (const b of bands) {
        b.mesh.position.x += b.speed * dt;
        if (b.mesh.position.x > b.x0 + b.span / 2) b.mesh.position.x -= b.span;
      }
      for (const { obj, y, rz, m } of movers) {
        const s = Math.sin(t * m.speed + (m.phase ?? 0));
        if (m.kind === "bob") {
          obj.position.y = y + m.amp * s;
          if (m.roll) obj.rotation.z = rz + m.roll * Math.sin(t * m.speed * 0.7 + (m.phase ?? 0) + 1);
        } else obj.rotation.z = rz + m.amp * s;
      }
      drift?.update(t, dt);
    },
    dispose() {
      disposed = true;
      root.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        // Shared primitive geometries and toon materials outlive one arena; only its own go.
        if (m.material instanceof ShaderMaterial && m.name !== HULL_TAG) m.material.dispose();
        if (m.geometry instanceof BufferGeometry && (m.name === "sky" || m.name === "fuji" || m.name === "mist" || m.name === "water" || m.name === "drift"))
          m.geometry.dispose();
      });
      (drift?.mesh.material as MeshBasicMaterial | undefined)?.dispose();
      drift?.mesh.dispose();
    },
  };
}

const FLAT_VERT = /* glsl */ `
varying float vDepth;
varying float vWorldY;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldY = world.y;
  vec4 mv = viewMatrix * world;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;
const FLAT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uFog;
uniform float uNear;
uniform float uFar;
uniform float uFoot;
uniform float uFootH;
varying float vDepth;
varying float vWorldY;
void main() {
  float haze = smoothstep(uNear, uFar, vDepth) * 0.16;
  float foot = uFootH > 0.0 ? (1.0 - smoothstep(uFoot, uFoot + uFootH, vWorldY)) * 0.6 : 0.0;
  // Mixed as the eye sees it (gamma 2.2): a linear mix pales a dark pigment far faster than a light one.
  vec3 c = mix(pow(uColor, vec3(1.0 / 2.2)), pow(uFog, vec3(1.0 / 2.2)), max(haze, foot));
  gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}
`;
// The two strengths above: 0.16 of the fog over a far block sets it back without bleaching its pigment
// (the full fog turned whole ridges into sky, and 0.32 grayed Fuji's indigo flank), and 0.6 at the foot lets it rise out of the mist like the prints'
// bokashi, where a hard unfogged base sat on the scene like a cut-out.
/** The foot fade covers this share of a flat node's height, up to FLAT_FOOT_MAX meters. */
const FLAT_FOOT = 0.3;
const FLAT_FOOT_MAX = 6;

/** A far block's material: its pigment unlit, a share of the arena's fog by distance, its foot fading
 *  into the fog color (the print's last impressions, sitting in the scene's air). */
function flatMaterial(color: Color, fog: ArenaLook["fog"], foot: number, footH: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: color.clone() },
      uFog: { value: new Color(fog.color) },
      uNear: { value: fog.near },
      uFar: { value: fog.far },
      uFoot: { value: foot },
      uFootH: { value: footH },
    },
    vertexShader: FLAT_VERT,
    fragmentShader: FLAT_FRAG,
    fog: false,
  });
}

/** Wider than this across the lane, a mesh is land (ground, a road, a field), not a thing standing on it: the deck is 4.3. */
const LAND_WIDE = 20;

/** Restyle a Blender arena for the stage: toon parts with ink, the far blocks flat and clear of the fog. */
function dressArena(scene: Object3D, look: ArenaLook, quality: Quality): Object3D {
  for (const name of [...SHADER_NODES, ...(quality === "low" ? look.lowSkip : [])]) scene.getObjectByName(name)?.removeFromParent();
  restyle(scene, (hex) => sharedToon(hex));
  // The land (anything wider than LAND_WIDE across the lane) never takes the side view's cut.
  scene.updateWorldMatrix(true, true);
  scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || m.userData[HULL_TAG] || !(m.material instanceof MeshToonMaterial)) return;
    const box = new Box3().setFromObject(m);
    if (box.max.x - box.min.x > LAND_WIDE) m.material = sharedToon(m.material.userData.pigment as string, false);
  });
  for (const name of look.flat) {
    const node = scene.getObjectByName(name);
    if (!node) continue;
    const hulls: Object3D[] = [];
    node.traverse((o) => {
      if ((o as Mesh).isMesh && o.userData[HULL_TAG]) hulls.push(o);
    });
    // A print's far blocks carry no key line.
    for (const h of hulls) h.removeFromParent();
    node.updateWorldMatrix(true, true);
    const box = new Box3().setFromObject(node);
    const footH = look.footless?.includes(name) ? 0 : Math.min(FLAT_FOOT * (box.max.y - box.min.y), FLAT_FOOT_MAX);
    const mats = new Map<string, ShaderMaterial>();
    node.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const color = (m.material as MeshBasicMaterial).color;
      const key = color.getHexString();
      let mat = mats.get(key);
      if (!mat) mats.set(key, (mat = flatMaterial(color, look.fog, box.min.y, footH)));
      m.material = mat;
      m.renderOrder = -9;
    });
  }
  return scene;
}

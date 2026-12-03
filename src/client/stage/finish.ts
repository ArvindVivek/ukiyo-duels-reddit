// Gear finishes on the held props (engine/content/cosmetics.ts weaponFinish and shieldFinish): a
// chosen finish repaints a weapon's or a shield's parts once, when the prop is built, and a starter
// leaves it as made. Each prop part falls in a tier (a blade's striking part, its edge, its fittings,
// its haft; a shield's face, its back, its trim) and each finish paints a tier one coat: a pigment, a
// fresnel rim for the sheen, a little glow, and on the wave finish white crests drawn across the
// part's own space (the prop files carry no UVs).
//
// Coats are shared by every prop that wears them, like sharedToon, and live as long as the page:
// there are a handful (finishes times tiers), so nothing is made per prop or per frame.
import { Color, type Material, type MeshToonMaterial } from "three";
import type { PropClass } from "./contracts";
import { gearIn, type Gear } from "../../shared/engine/content/cosmetics";
import { getItem } from "../../shared/engine/items";
import { PIGMENT } from "./palette";
import { sharedToon, toonMaterial } from "./toon";

export type FinishKind = "weapon" | "shield";
export type WeaponTier = "strike" | "edge" | "fitting" | "haft";
export type ShieldTier = "face" | "back" | "trim";
export type FinishTier = WeaponTier | ShieldTier;

/** The prop families a finish reaches. Cups, charms, scrolls and dice are never finished. */
const KIND_OF_CLASS: Readonly<Partial<Record<PropClass, FinishKind>>> = {
  blade: "weapon",
  heavy: "weapon",
  polearm: "weapon",
  dagger: "weapon",
  bow: "weapon",
  crossbow: "weapon",
  thrown: "weapon",
  whip: "weapon",
  "shield-round": "shield",
  "shield-tower": "shield",
  "shield-plank": "shield",
};

/**
 * Which finish slot paints `prop` held for `card`, or null. A card that is not a weapon or a shield
 * keeps its look even when drawn with a weapon's family: the smoke bomb and the firecracker are
 * thrown like a kunai but they are abilities, not weapons.
 */
export function finishKindOf(prop: PropClass, card: string | null = null): FinishKind | null {
  const kind = KIND_OF_CLASS[prop];
  if (!kind) return null;
  const slot = card ? getItem(card)?.slot : undefined;
  return slot === "special" || slot === "mend" ? null : kind;
}

/** A tier's paint: the pigment, an emissive share of it, and the wave crests' color. */
export interface FinishCoat {
  readonly pigment: string;
  readonly glow?: number;
  readonly crest?: string;
}

export interface Finish {
  readonly kind: FinishKind;
  /** The fresnel sheen at grazing angles, and how strong it is. */
  readonly rim: string;
  readonly rimAmt: number;
  /** A tier left out stays as made. */
  readonly coats: Readonly<Partial<Record<FinishTier, FinishCoat>>>;
}

/**
 * Every non-starter finish. The rims stay at 0.4 or under and the glows at 0.3 or under: the stage's
 * bloom starts at luminance 1, so a finish shines on its edges without blowing out into a light.
 */
export const FINISHES: Readonly<Record<string, Finish>> = {
  // Deep red urushi over the whole weapon, a vermilion edge, gold fittings, a black lacquer haft.
  "wfin-lacquer": {
    kind: "weapon",
    rim: PIGMENT.washi,
    rimAmt: 0.35,
    coats: {
      strike: { pigment: PIGMENT.lacquer },
      edge: { pigment: PIGMENT.vermilion },
      fitting: { pigment: PIGMENT.gold },
      haft: { pigment: PIGMENT.sumi },
    },
  },
  // Cool silver-blue steel with a pale edge that glows softly, as if it held the moonlight.
  "wfin-moon": {
    kind: "weapon",
    rim: PIGMENT.frost,
    rimAmt: 0.4,
    coats: {
      strike: { pigment: PIGMENT.moonSilver, glow: 0.1 },
      edge: { pigment: PIGMENT.moonPale, glow: 0.3 },
      fitting: { pigment: PIGMENT.prussianLight },
      haft: { pigment: PIGMENT.prussianDeep },
    },
  },
  // Blossom pink with pale petal edges and fittings, on a dark plum-wood haft.
  "wfin-sakura": {
    kind: "weapon",
    rim: PIGMENT.white,
    rimAmt: 0.3,
    coats: {
      strike: { pigment: PIGMENT.sakuraDeep },
      edge: { pigment: PIGMENT.sakura },
      fitting: { pigment: PIGMENT.sakura },
      haft: { pigment: PIGMENT.plumBrown },
    },
  },
  // Hokusai's Prussian blue with white crests rolling across the face, a washi trim.
  "sfin-wave": {
    kind: "shield",
    rim: PIGMENT.ice,
    rimAmt: 0.25,
    coats: {
      face: { pigment: PIGMENT.prussian, crest: PIGMENT.white },
      back: { pigment: PIGMENT.prussianDeep },
      trim: { pigment: PIGMENT.washi },
    },
  },
  // Gold leaf over the face, a brighter trim that glows warm, a bronze back.
  "sfin-gold": {
    kind: "shield",
    rim: PIGMENT.goldLight,
    rimAmt: 0.35,
    coats: {
      face: { pigment: PIGMENT.gold, glow: 0.12 },
      back: { pigment: PIGMENT.bronze },
      trim: { pigment: PIGMENT.goldLight, glow: 0.2 },
    },
  },
};

/** The finish `gear` puts on `prop` held for `card`, or null when it stays as made. */
export function finishFor(gear: Gear | undefined, prop: PropClass | null, card: string | null = null): string | null {
  const kind = prop && finishKindOf(prop, card);
  if (!kind) return null;
  const id = gearIn(gear, kind === "weapon" ? "weaponFinish" : "shieldFinish");
  return FINISHES[id]?.kind === kind ? id : null;
}

// ---- tiers -----------------------------------------------------------------------------------------

/**
 * The Blender props' roles (public/assets/props/manifest.json) by tier. A role missing here keeps
 * its paint: cords, tassels, strings, wraps, gems and painted marks are what make each prop its own.
 */
const ROLE_TIER: Readonly<Record<FinishKind, Readonly<Record<string, FinishTier>>>> = {
  weapon: {
    ...tiers("strike", "blade", "fuller", "teeth", "head", "stud", "body", "wood", "lash", "stave", "prod"),
    ...tiers("edge", "edge"),
    ...tiers("fitting", "guard", "fitting", "band", "cap", "wedge", "ring", "tip", "knob"),
    ...tiers("haft", "grip", "shaft", "haft", "handle", "stock", "butt", "rail", "knot"),
  },
  shield: {
    ...tiers("face", "face", "board", "boardLight", "boardDark", "bowl", "dome", "scute", "canopy", "straw", "weave", "leaf", "sleeve", "cane", "slat", "lame"),
    ...tiers("back", "back", "seam", "lining", "strap", "leg"),
    ...tiers("trim", "rim", "boss", "crest", "band", "iron", "plate", "edge", "nail", "rib", "horns", "knuckle", "stick", "rivet", "frame", "batten", "node", "rope", "cap", "ring"),
  },
};

function tiers(tier: FinishTier, ...roles: string[]): Record<string, FinishTier> {
  return Object.fromEntries(roles.map((r) => [r, tier]));
}

/**
 * The graybox props (propModels.ts) by family and pigment: they have no roles, only the pigments
 * their parts are painted, and within a family each pigment is one kind of part.
 */
const GRAY_TIER: Readonly<Partial<Record<PropClass, Readonly<Record<string, FinishTier>>>>> = {
  blade: { [PIGMENT.white]: "strike", [PIGMENT.gold]: "fitting", [PIGMENT.sumi]: "haft" },
  heavy: { [PIGMENT.sumiSoft]: "strike", [PIGMENT.ash]: "fitting", [PIGMENT.woodDark]: "haft" },
  polearm: { [PIGMENT.white]: "strike", [PIGMENT.sumi]: "fitting", [PIGMENT.wood]: "haft" },
  dagger: { [PIGMENT.white]: "strike", [PIGMENT.gold]: "fitting", [PIGMENT.sumi]: "haft" },
  bow: { [PIGMENT.woodDark]: "strike", [PIGMENT.vermilion]: "haft" },
  crossbow: { [PIGMENT.sumiSoft]: "strike", [PIGMENT.ash]: "fitting", [PIGMENT.wood]: "haft" },
  thrown: { [PIGMENT.ash]: "strike", [PIGMENT.sumiSoft]: "fitting", [PIGMENT.sumi]: "haft" },
  whip: { [PIGMENT.furDark]: "strike", [PIGMENT.woodDark]: "haft" },
  "shield-round": { [PIGMENT.vermilion]: "face", [PIGMENT.gold]: "trim" },
  "shield-tower": { [PIGMENT.prussian]: "face", [PIGMENT.vermilion]: "trim", [PIGMENT.gold]: "trim" },
  "shield-plank": { [PIGMENT.woodPale]: "face", [PIGMENT.woodDark]: "trim" },
};

/** The tier a Blender prop's role falls in for a finish of `kind`, or null (it keeps its paint). */
export function roleTier(kind: FinishKind, role: string): FinishTier | null {
  return ROLE_TIER[kind][role] ?? null;
}

/** The tier a graybox part of `prop` in pigment `hex` falls in, or null. */
export function grayTier(prop: PropClass, hex: string): FinishTier | null {
  return GRAY_TIER[prop]?.[hex] ?? null;
}

/** For restyle (glb.ts): the coat `finish` puts on each role, or null where the role keeps its paint. */
export function finishRoles(finish: string): (role: string) => Material | null {
  const f = FINISHES[finish];
  return (role) => {
    const tier = f && roleTier(f.kind, role);
    return tier ? finishCoat(finish, tier) : null;
  };
}

/** For buildProp (propModels.ts): `prop`'s graybox in `finish`, the untouched parts in scenery paint. */
export function finishPaint(finish: string, prop: PropClass): (hex: string) => Material {
  return (hex) => {
    const tier = grayTier(prop, hex);
    return (tier && finishCoat(finish, tier)) || sharedToon(hex);
  };
}

/** The shared material for `finish`'s coat on `tier`, or null when that tier stays as made. */
export function finishCoat(finish: string, tier: FinishTier): MeshToonMaterial | null {
  const f = FINISHES[finish];
  const coat = f?.coats[tier];
  return coat ? coatMaterial(coat, f.rim, f.rimAmt) : null;
}

// ---- the coat material -----------------------------------------------------------------------------

const RIM_PARS = /* glsl */ `
  uniform vec3 uRim;
  uniform float uRimAmt;
  uniform vec3 uCrest;
  uniform float uCrestAmt;
  varying vec3 vFinishPos;
`;
/**
 * The fresnel rim: brightest where the surface turns away from the eye, cubed so it stays a thin
 * line on the silhouette and never washes the face of the part.
 */
const RIM_FRAG = /* glsl */ `
  float rimF = 1.0 - abs(dot(normalize(vViewPosition), normal));
  outgoingLight += uRim * (rimF * rimF * rimF) * uRimAmt;
  #include <opaque_fragment>
`;
/**
 * The wave's crests: rings rolling out from the part's own origin, bent by a slow ripple so they read
 * as water, not a target. CREST_FREQ rings a meter puts six or so across a held round shield's face.
 */
const CREST_FREQ = 22;
const CREST_FRAG = /* glsl */ `
  #include <color_fragment>
  float crestR = length(vFinishPos) * ${CREST_FREQ.toFixed(1)} + 0.35 * sin((vFinishPos.x + vFinishPos.y + vFinishPos.z) * 31.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, uCrest, step(0.8, fract(crestR)) * uCrestAmt);
`;

const coats = new Map<string, MeshToonMaterial>();

/**
 * A toon material in a coat's pigment with the rim and, when it has one, the crest. The uniforms are
 * each material's own while every coat compiles the same code, so all of them share one program.
 */
export function coatMaterial(coat: FinishCoat, rim: string, rimAmt: number): MeshToonMaterial {
  const key = `${coat.pigment} ${coat.glow ?? 0} ${coat.crest ?? ""} ${rim} ${rimAmt}`;
  let m = coats.get(key);
  if (m) return m;
  m = toonMaterial(coat.pigment);
  if (coat.glow) m.emissive.set(coat.pigment).multiplyScalar(coat.glow);
  const u = {
    uRim: { value: new Color(rim) },
    uRimAmt: { value: rimAmt },
    uCrest: { value: new Color(coat.crest ?? coat.pigment) },
    uCrestAmt: { value: coat.crest ? 1 : 0 },
  };
  m.userData.finish = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vFinishPos;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvFinishPos = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${RIM_PARS}`)
      .replace("#include <color_fragment>", CREST_FRAG)
      .replace("#include <opaque_fragment>", RIM_FRAG);
  };
  m.customProgramCacheKey = () => "finishToon";
  coats.set(key, m);
  return m;
}

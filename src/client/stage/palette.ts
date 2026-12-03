// The pigments every 3D surface and VFX draws from: ukiyo-e names, shaded bold and saturated
// (vivid() below). One table, so the stage reads as one world: no color literal lives anywhere else
// in client/three.
// DOM text never uses these directly; the HUD reads styles/kl-tokens.css.
import type { Color } from "three";

export const PIGMENT = {
  /** Prussian blue (bero-ai), the pigment Hokusai's waves made famous. */
  prussian: "#1f3a5f",
  prussianDeep: "#13253f",
  prussianLight: "#4f7396",
  /** Indigo (ai), robes and hakama. */
  indigo: "#2c3566",
  /** Vermilion (shu), lacquer, seals, banners. */
  vermilion: "#d4452b",
  vermilionDeep: "#9c2d1c",
  /** Sumi ink: outlines, ink splashes, roof tiles. */
  sumi: "#1c1b20",
  sumiSoft: "#3a3840",
  /** Washi paper: the print's ground, highlights, mist bands. */
  washi: "#f1e7d0",
  washiShade: "#dccaa6",
  /** Gold leaf (kinpaku): crits and everything Gilded. */
  gold: "#c99a2e",
  goldLight: "#f0cf6a",
  bronze: "#94663a",
  /** Wood of the bridge, light and dark. */
  wood: "#9a6a43",
  woodDark: "#5e3d27",
  woodPale: "#b88a5c",
  /** Pine green (matsu), leaves and venom. */
  pine: "#3f5d3a",
  moss: "#6f8f45",
  venom: "#7fae3c",
  /** Plum (ume-murasaki), curses and the kunoichi's garb. */
  plum: "#5b3256",
  hex: "#7a4a9a",
  ochre: "#c4862f",
  ember: "#e8762a",
  crimson: "#a3263a",
  frost: "#cfe7ef",
  ice: "#8cc4dc",
  ash: "#8e8a84",
  stone: "#a59f94",
  /** Cherry blossom, for the victory petals: the only pink in the world, so it stays rare. */
  sakura: "#f4c6cf",
  sakuraDeep: "#e49aab",
  /** Gear finishes (finish.ts) and dice skins (dice.ts): only what a player chose wears these. */
  lacquer: "#7a1c1f",
  moonSilver: "#b8c6d9",
  moonPale: "#e3ecf6",
  plumBrown: "#4a2c33",
  cedar: "#a3603b",
  jade: "#4c9a77",
  /** Skin and fur tones (graybox only: real skin comes with the Phase 5 parts). */
  skinLight: "#e9c9a3",
  skinWarm: "#d6a77c",
  skinDeep: "#a8754f",
  fur: "#8a6a4a",
  furDark: "#4e3a2a",
  white: "#f7f3ea",
} as const;

export type PigmentName = keyof typeof PIGMENT;

/**
 * The stage's color lift (docs/design/LOOK.md §6: bold, saturated toys, not a faded print). Every
 * pigment the stage shades is lifted once, where its material is made (toon.ts toonMaterial, glb.ts),
 * and the Blender files' vertex colors once as they load, so the table above and the .glb files keep
 * the art's own values. Saturation rises along 1 - (1 - s)^1.6 (a gray stays near gray, a mid
 * color gains most) and value along v^0.9; light colors (value 0.72 up) take only a fifth of the
 * saturation lift, or washi and skin turned egg-yellow and orange.
 */
const VIVID_SAT = 1.6;
const VIVID_VALUE = 0.9;
const VIVID_LIGHT = [0.72, 0.95, 0.8] as const;
/**
 * Earth tones (wood, skin, fur, leather: the muted oranges) keep their own saturation and lean a
 * little toward rose, the warm brown wood and pink-undertoned skin of a Supercell toy; lifted like a
 * pigment they read as orange. EARTH_HUE is the hue band in degrees (soft over EARTH_FEATHER), and
 * EARTH_SAT the saturation band: under it a neutral (washi), over it a true pigment (ember, gold,
 * vermilion), both lifted as before. Every other hue holds.
 */
const EARTH_HUE = [10, 36] as const;
const EARTH_FEATHER = 5;
const EARTH_SAT = [0.15, 0.68] as const;
const EARTH_SAT_FEATHER = 0.08;
const EARTH_ROSE = 16;
const EARTH_PULL = 0.45;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const within = (x: number, lo: number, hi: number, f: number) => smooth(lo - f, lo, x) * (1 - smooth(hi, hi + f, x));

/** How much of an earth tone a color is (0-1), from its hue (0-6 sextants) and saturation. */
export function earthWeight(h: number, s: number): number {
  return within(h * 60, EARTH_HUE[0], EARTH_HUE[1], EARTH_FEATHER) * within(s, EARTH_SAT[0], EARTH_SAT[1], EARTH_SAT_FEATHER);
}

/** vivid() on sRGB channels in 0-1. */
export function vividRgb(r: number, g: number, b: number): [number, number, number] {
  const v = Math.max(r, g, b);
  const c = v - Math.min(r, g, b);
  if (v <= 0) return [0, 0, 0];
  const s = c / v;
  let h = 0;
  if (c > 0) {
    if (v === r) h = ((g - b) / c + 6) % 6;
    else if (v === g) h = (b - r) / c + 2;
    else h = (r - g) / c + 4;
  }
  const [lo, hi, keep] = VIVID_LIGHT;
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  const k = 1 - keep * t * t * (3 - 2 * t);
  const e = earthWeight(h, s);
  const s2 = s + (1 - Math.pow(1 - s, VIVID_SAT) - s) * k * (1 - e);
  const h2 = h + (EARTH_ROSE / 60 - h) * EARTH_PULL * e;
  const v2 = Math.pow(v, VIVID_VALUE);
  const f = (n: number) => {
    const x = (n + h2) % 6;
    return v2 - v2 * s2 * Math.max(0, Math.min(x, 4 - x, 1));
  };
  return [f(5), f(3), f(1)];
}

/** A "#rrggbb" pigment, lifted (vividRgb). */
export function vivid(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const out = vividRgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  return `#${out.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** vivid() on a three.js color in its working (linear) space, in place. */
export function vividColor(c: Color): Color {
  c.convertLinearToSRGB();
  const [r, g, b] = vividRgb(c.r, c.g, c.b);
  return c.setRGB(r, g, b).convertSRGBToLinear();
}

/** sRGB hex ("#rrggbb") to linear-light RGB in 0-1, for shader attributes. */
export function hexToLinear(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
}

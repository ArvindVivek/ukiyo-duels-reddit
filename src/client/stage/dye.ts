// Dyes on the Blender fighters (PLAN Part 5): each fighter .glb carries a dye mask beside its flat
// albedo (COLOR_1: R = dye 1, G = dye 2, B = dye 3, black = never tinted; manifest.json). A dyed
// channel takes the dye's color but keeps the albedo's light and dark: a kasa's ribs or a striped
// sash stay darker than the cloth around them, measured against the channel's main color.
import { Color, Vector3, type BufferAttribute, type BufferGeometry, type InterleavedBufferAttribute, type MeshToonMaterial } from "three";
import { dyeHex, type DyeSet } from "../../shared/engine/content/cosmetics";
import { vivid } from "./palette";
import { fighterToon, sculpt } from "./toon";

/** Rec. 709 luma, as the shader weighs it (the albedo and the dyes are linear). */
const LUMA = [0.2126, 0.7152, 0.0722] as const;
/**
 * How far a dyed patch may stray from its dye: a stripe half as bright as the main cloth stays half
 * as bright, but nothing goes darker than 0.45 or brighter than 1.6 of the dye, so ink black and snow
 * white still read as patterns rather than flat black or a white-out.
 */
const SHADE_MIN = 0.45;
const SHADE_MAX = 1.6;

const DYE_VERT_PARS = /* glsl */ `#include <color_pars_vertex>
attribute vec3 color_1;
varying vec3 vDyeMask;`;
const DYE_VERT = /* glsl */ `#include <color_vertex>
vDyeMask = color_1;`;
const DYE_FRAG_PARS = /* glsl */ `#include <color_pars_fragment>
varying vec3 vDyeMask;
uniform vec3 uDye[3];
uniform vec3 uDyeOn;
uniform vec3 uDyeBase;`;
const DYE_FRAG = /* glsl */ `
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
  vec3 albedo = vColor.rgb;
  vec3 dyeW = clamp(vDyeMask, 0.0, 1.0) * uDyeOn;
  float dyeSum = min(dyeW.r + dyeW.g + dyeW.b, 1.0);
  float dyeL = dot(albedo, vec3(${LUMA.join(", ")}));
  vec3 dyeShade = clamp(vec3(dyeL) / max(uDyeBase, vec3(1e-3)), ${SHADE_MIN.toFixed(2)}, ${SHADE_MAX.toFixed(2)});
  vec3 dyed = dyeW.r * uDye[0] * dyeShade.x + dyeW.g * uDye[1] * dyeShade.y + dyeW.b * uDye[2] * dyeShade.z;
  diffuseColor.rgb *= albedo * (1.0 - dyeSum) + dyed;
  #ifdef USE_COLOR_ALPHA
    diffuseColor.a *= vColor.a;
  #endif
#endif`;

/** One fighter's dyes as shader uniforms, shared by all its dyeable materials. */
export interface DyeUniforms {
  readonly uDye: { value: [Color, Color, Color] };
  readonly uDyeOn: { value: Vector3 };
  readonly uDyeBase: { value: Vector3 };
}

/** Uniforms for a fighter whose channels' main colors have these lumas (dyeBases). */
export function dyeUniforms(base: readonly [number, number, number]): DyeUniforms {
  return {
    uDye: { value: [new Color(), new Color(), new Color()] },
    uDyeOn: { value: new Vector3() },
    uDyeBase: { value: new Vector3(...base) },
  };
}

/** Sets the uniforms from a dye set; a null (or unknown) channel stays as made. */
export function setDyeUniforms(u: DyeUniforms, dyes: DyeSet): void {
  dyes.forEach((id, i) => {
    const hex = dyeHex(id);
    if (hex) u.uDye.value[i].set(vivid(hex));
    u.uDyeOn.value.setComponent(i, hex ? 1 : 0);
  });
}

/** fighterToon that reads the dye mask: its own material (it flashes), sharing one program with every other dyed fighter. */
export function dyedFighterToon(u: DyeUniforms): MeshToonMaterial {
  const m = fighterToon("#ffffff");
  m.vertexColors = true;
  m.onBeforeCompile = (shader) => {
    sculpt(shader);
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader.replace("#include <color_pars_vertex>", DYE_VERT_PARS).replace("#include <color_vertex>", DYE_VERT);
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_pars_fragment>", DYE_FRAG_PARS).replace("#include <color_fragment>", DYE_FRAG);
  };
  m.customProgramCacheKey = () => "fighterToonDyed";
  return m;
}

type Attr = BufferAttribute | InterleavedBufferAttribute;

/**
 * Each channel's main color, as a luma: the albedo most of that channel's vertices wear (a mode, so
 * the stripes and trims inside a channel don't pull it). 1 for a channel nothing wears.
 */
export function dyeBases(geometries: readonly BufferGeometry[]): [number, number, number] {
  const counts: Map<string, { n: number; l: number }>[] = [new Map(), new Map(), new Map()];
  for (const g of geometries) {
    const albedo = g.getAttribute("color") as Attr | undefined;
    const mask = g.getAttribute("color_1") as Attr | undefined;
    if (!albedo || !mask) continue;
    for (let v = 0; v < mask.count; v++) {
      for (let c = 0; c < 3; c++) {
        if (mask.getComponent(v, c) < 0.5) continue;
        const r = albedo.getX(v), gr = albedo.getY(v), b = albedo.getZ(v);
        // Quantized to 1/64 so one painted color counts as one, whatever the attribute's precision.
        const key = `${Math.round(r * 64)},${Math.round(gr * 64)},${Math.round(b * 64)}`;
        const e = counts[c].get(key);
        if (e) e.n++;
        else counts[c].set(key, { n: 1, l: LUMA[0] * r + LUMA[1] * gr + LUMA[2] * b });
      }
    }
  }
  const mode = (m: Map<string, { n: number; l: number }>) => {
    let best = { n: 0, l: 1 };
    for (const e of m.values()) if (e.n > best.n) best = e;
    return best.l;
  };
  return [mode(counts[0]), mode(counts[1]), mode(counts[2])];
}

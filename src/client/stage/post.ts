// The stage's finish (docs/design/LOOK.md §6), one postprocessing Effect after bloom: a clean grade
// (a touch more saturation and contrast, so the toon colors sit bold on the screen), a light vignette,
// and the crit's ink wash at the edges. No grain and no color steps: the stage reads as polished toys,
// not a print. The crit's cut scene adds three more, all driven by StageModel: the windup's grade (the
// edges sink gray and dark, holding the eye on the attacker), the impact frame (the whole frame flips
// for a few frames to a two-ink negative, sumi and washi with vermilion where the effects burn, and
// rays of speed lines, like an anime or arcade fighter's impact frame), and the kick after it (a radial
// zoom blur with the red and blue pulled apart toward the edges).
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";
import { Color, Uniform } from "three";
import { PIGMENT } from "./palette";

/**
 * The kick's zoom blur: taps along the line to the middle, how far in the last reaches at the kick's
 * peak (a share of the way), and how far apart the red and blue inks are pulled. Six taps is the
 * fewest that read as a streak, not a double image, at 8 percent.
 */
const KICK_TAPS = 6;
const KICK_SPAN = 0.08;
const KICK_SPLIT = 0.012;

const FRAGMENT = /* glsl */ `
#define KICK_TAPS ${KICK_TAPS}
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;
uniform float uWash;
uniform vec3 uWashColor;
uniform float uImpact;
uniform float uKick;
uniform float uGrade;
uniform vec3 uInkDark;
uniform vec3 uInkLight;
uniform vec3 uInkAccent;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

// Smooth value noise, for the brush edge of the wash.
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = max(inputColor.rgb, 0.0);
  vec2 px = uv * resolution;
  vec2 d = (uv - 0.5) * vec2(aspect, 1.0) / max(aspect, 1.0);
  float r = length(d);

  // The crit's kick: a zoom blur toward the middle, red and blue pulled apart. The taps read the
  // pass's input, which is before bloom (merged into this pass), so this pixel's glow is added back.
  if (uKick > 0.001) {
    vec3 glow = c - max(texture2D(inputBuffer, uv).rgb, 0.0);
    vec2 toMid = uv - 0.5;
    vec3 acc = vec3(0.0);
    for (int i = 0; i < KICK_TAPS; i++) {
      float s = 1.0 - uKick * ${KICK_SPAN.toFixed(4)} * float(i) / float(KICK_TAPS - 1);
      acc += texture2D(inputBuffer, 0.5 + toMid * s).rgb;
    }
    acc /= float(KICK_TAPS);
    float split = uKick * ${KICK_SPLIT.toFixed(4)};
    acc.r = 0.5 * acc.r + 0.5 * texture2D(inputBuffer, 0.5 + toMid * (1.0 + split)).r;
    acc.b = 0.5 * acc.b + 0.5 * texture2D(inputBuffer, 0.5 + toMid * (1.0 - split)).b;
    c = max(acc + glow, 0.0);
  }
  // Where the effects burn past white (bloom's glow), before the grade.
  float hot = smoothstep(0.95, 1.3, max(c.r, max(c.g, c.b)));
  // The grade, in display space (gamma) where it reads even to the eye: saturation pushed away from
  // the pixel's gray, then a gentle S around mid gray.
  vec3 g = pow(c, vec3(1.0 / 2.2));
  float gray = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = max(mix(vec3(gray), g, uSaturation), 0.0);
  vec3 lo = clamp(g, 0.0, 1.0);
  g = mix(g, lo * lo * (3.0 - 2.0 * lo), uContrast) + max(g - 1.0, 0.0);
  c = pow(g, vec3(2.2));

  // The windup's held breath: away from the middle the frame grays and darkens.
  float held = uGrade * smoothstep(0.16, 0.62, r);
  c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), held * 0.7);
  c *= 1.0 - held * 0.45;

  c *= mix(uVignette, 1.0, smoothstep(0.75, 0.25, r));

  // The crit's ink wash floods in from the frame's edge, ragged like a brush.
  float rag = vnoise(px / 46.0) * 0.12 + vnoise(px / 11.0) * 0.04;
  float edge = smoothstep(0.28, 0.62, r + rag);
  c = mix(c, uWashColor, clamp(uWash * edge, 0.0, 0.85));

  // The impact frame: light turns sumi and shadow washi, cut hard at mid gray; the burning
  // effects burn vermilion, and rays of the opposite ink streak in from the edges.
  if (uImpact > 0.001) {
    float l = dot(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), vec3(0.299, 0.587, 0.114));
    float paper = 1.0 - smoothstep(0.46, 0.54, l);
    vec3 neg = mix(uInkDark, uInkLight, paper);
    float ray = step(0.82, hash(vec2(floor(atan(d.y, d.x) * 60.0), 7.0))) * smoothstep(0.2, 0.62, r + rag);
    neg = mix(neg, mix(uInkLight, uInkDark, paper), ray * 0.9);
    neg = mix(neg, uInkAccent, hot);
    c = mix(c, neg, uImpact);
  }

  outputColor = vec4(c, inputColor.a);
}
`;

/**
 * The grade. SATURATION 1.1 and CONTRAST 0.18 (a share of a smoothstep S) give the toon colors their
 * last push on screen without clipping skin to orange; they are mild because the materials are lifted
 * already (palette.ts vivid). VIGNETTE 0.92 darkens the corners just enough to frame the fighters.
 */
const SATURATION = 1.1;
const CONTRAST = 0.18;
const VIGNETTE = 0.92;

export class FinishEffect extends Effect {
  constructor() {
    super("FinishEffect", FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      // The kick's zoom blur reads neighboring pixels of the input.
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([
        ["uSaturation", new Uniform(SATURATION)],
        ["uContrast", new Uniform(CONTRAST)],
        ["uVignette", new Uniform(VIGNETTE)],
        ["uWash", new Uniform(0)],
        ["uWashColor", new Uniform(new Color(PIGMENT.sumi))],
        ["uImpact", new Uniform(0)],
        ["uKick", new Uniform(0)],
        ["uGrade", new Uniform(0)],
        ["uInkDark", new Uniform(new Color(PIGMENT.sumi))],
        ["uInkLight", new Uniform(new Color(PIGMENT.washi))],
        ["uInkAccent", new Uniform(new Color(PIGMENT.vermilion))],
      ]),
    });
  }

  /** The crit's ink wash, 0-1, set every frame. */
  setWash(v: number): void {
    (this.uniforms.get("uWash") as Uniform<number>).value = v;
  }

  /** The impact frame's two-ink negative, 0-1 (StageModel.impact), set every frame. */
  setImpact(v: number): void {
    (this.uniforms.get("uImpact") as Uniform<number>).value = v;
  }

  /** The crit's kick, 0-1 (StageModel.kick): the zoom blur and ink split. */
  setKick(v: number): void {
    (this.uniforms.get("uKick") as Uniform<number>).value = v;
  }

  /** The cut scenes' grade, 0-1 (StageModel.grade): gray, dark edges. */
  setGrade(v: number): void {
    (this.uniforms.get("uGrade") as Uniform<number>).value = v;
  }
}

// The KO Print: the knockout blow, pulled off the live stage as a picture you can keep. It renders
// the scene once more into offscreen targets (the live canvas keeps preserveDrawingBuffer off, which
// would cost every frame), supersampled and square, with its own bloom (so the finisher's sparks and
// ink glow as they do live) and a poster finish a step bolder than the live one: richer color and
// contrast, and a clean dark line around every figure. The panel frames the result as a poster.
import {
  Color,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import { PIGMENT } from "./palette";

/** The print's long side in pixels: sharp on any phone screen, small enough to share in a chat. */
export const PRINT_LONG_SIDE = 1080;
/** The scene is drawn at twice the print size and averaged down, so the ink lines are smooth. */
export const PRINT_SUPERSAMPLE = 2;
/** The picture is square on every screen: a post in a chat or a feed, and the poster frame's window. */
export const PRINT_ASPECT = 1;

/** The print's size for a stage of `width` by `height` (any units): the same shape, long side capped. */
export function printSize(width: number, height: number, longSide = PRINT_LONG_SIDE): { width: number; height: number } {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const k = longSide / Math.max(w, h);
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/**
 * The print camera's vertical field of view (degrees) for a live camera of `fov` at `liveAspect`,
 * printed at `printAspect`. A print narrower than the screen keeps the height and crops the sides
 * (a laptop's wide frame); a wider one keeps the width and shows more above and below (a phone held
 * tall), so the knockout the live camera framed is always whole.
 */
export function printFov(fov: number, liveAspect: number, printAspect: number): number {
  if (!(liveAspect > 0) || !(printAspect > 0) || printAspect <= liveAspect) return fov;
  const half = (fov * Math.PI) / 360;
  return (Math.atan((Math.tan(half) * liveAspect) / printAspect) * 360) / Math.PI;
}

/** WebGL reads rows bottom first; an image wants them top first. Returns a new buffer. */
export function flipRows(pixels: Uint8Array, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const row = width * 4;
  const out = new Uint8ClampedArray(pixels.length);
  for (let y = 0; y < height; y++) out.set(pixels.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  return out;
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// A step down the bloom chain: four bilinear taps average a 4x4 block of source texels, so a target
// a quarter (or a half) the size misses no spark. The first step keeps only what glows (the
// effects, over the live bloom's threshold); the later ones keep everything.
export const BLOOM_DOWN_FRAG = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uBright;
uniform float uThreshold;
uniform float uSmooth;
varying vec2 vUv;

void main() {
  vec3 c = texture2D(tSource, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSource, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = vec4(c * mix(1.0, smoothstep(uThreshold, uThreshold + uSmooth, l), uBright), 1.0);
}
`;

// A 9-tap gaussian along one axis in five bilinear taps.
export const BLOOM_BLUR_FRAG = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uStep;
varying vec2 vUv;

void main() {
  vec3 c = texture2D(tSource, vUv).rgb * 0.2270270270;
  c += texture2D(tSource, vUv + uStep * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSource, vUv - uStep * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSource, vUv + uStep * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tSource, vUv - uStep * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}
`;

// The print finish. The scene arrives linear and unclamped; the bloom is added there, then the
// finish writes display-ready (gamma) bytes itself, so the target stays raw.
export const PRINT_FRAG = /* glsl */ `
#include <packing>
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tBloomA;
uniform sampler2D tBloomB;
uniform sampler2D tBloomC;
uniform vec2 uTexel;
uniform vec2 uSize;
uniform float uNear;
uniform float uFar;
uniform float uBloom;
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;
uniform vec3 uInk;
varying vec2 vUv;

float depthAt(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
}

void main() {
  // One output pixel covers a 2x2 block of scene texels; a bilinear tap at its center averages them.
  vec3 lin = texture2D(tScene, vUv).rgb;
  // Three widths of glow, tight to wide, like the live bloom's mip chain.
  vec3 glow = texture2D(tBloomA, vUv).rgb * 0.45 + texture2D(tBloomB, vUv).rgb * 0.35 + texture2D(tBloomC, vUv).rgb * 0.3;
  lin += glow * uBloom;
  vec3 g = pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2));

  // The grade: saturation pushed away from the pixel's gray, then an S around mid gray.
  float gray = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = clamp(mix(vec3(gray), g, uSaturation), 0.0, 1.0);
  g = mix(g, g * g * (3.0 - 2.0 * g), uContrast);

  // The line: where a figure stands in front of what is behind it (a jump in depth), one output
  // pixel wide, so every silhouette reads as a clean sticker edge. Color inside a figure is left to
  // its own outline and shading.
  vec2 o = uTexel * 2.0;
  float d = depthAt(vUv);
  float dx = depthAt(vUv + vec2(o.x, 0.0)) - depthAt(vUv - vec2(o.x, 0.0));
  float dy = depthAt(vUv + vec2(0.0, o.y)) - depthAt(vUv - vec2(0.0, o.y));
  float line = smoothstep(0.06, 0.14, length(vec2(dx, dy)) / max(d, 0.1));
  g = mix(g, uInk, line * 0.85);

  vec2 c = vUv - 0.5;
  g *= mix(uVignette, 1.0, smoothstep(0.78, 0.3, length(c * vec2(uSize.x / max(uSize.x, uSize.y), uSize.y / max(uSize.x, uSize.y)))));

  gl_FragColor = vec4(clamp(g, 0.0, 1.0), 1.0);
}
`;

/**
 * The print's grade, a step past the live finish's (post.ts 1.1 / 0.18 / 0.92): a still picture
 * shown small wants bolder color and contrast to read, and a little more vignette to frame the KO.
 */
export const PRINT_SATURATION = 1.18;
export const PRINT_CONTRAST = 0.28;
export const PRINT_VIGNETTE = 0.88;
/**
 * The print's bloom, with the live one's threshold and smoothing (BattleStage Post: threshold 1,
 * smoothing 0.15) so only the effects glow, but weaker than its 0.9-1.1 intensity: this chain's three
 * levels gather the glow into fewer, wider steps than the live mip chain, and at full strength the
 * knockout's gold rings smeared a haze over the one falling. 0.6 keeps the halo the live frame shows.
 */
export const PRINT_BLOOM = 0.6;
export const PRINT_BLOOM_THRESHOLD = 1;
export const PRINT_BLOOM_SMOOTH = 0.15;

/** A pigment's display (sRGB) values as they are, for a shader that writes display bytes itself. */
function gammaOf(hex: string): Color {
  return new Color().setStyle(hex, LinearSRGBColorSpace);
}

function target(width: number, height: number, type: typeof HalfFloatType | typeof UnsignedByteType, filter: typeof LinearFilter | typeof NearestFilter, depth?: DepthTexture): WebGLRenderTarget {
  // three reads an explicit undefined depthTexture as a texture; only null means none.
  const t = new WebGLRenderTarget(width, height, { type, depthBuffer: !!depth, depthTexture: depth ?? null });
  t.texture.minFilter = filter;
  t.texture.magFilter = filter;
  return t;
}

/**
 * Draw `scene` from `camera` (shot at `liveAspect`; the stage passes its square print camera, so 1) as
 * a square KO Print and read it back as RGBA rows, top first. Every draw is issued now, on the frame it is called, and the targets are freed
 * at once; only the readback waits, on the GPU's own fence, so the live frame never stalls for it.
 * Rejects on any WebGL failure; the caller turns that into null.
 */
export function renderKoPrint(gl: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, liveAspect: number): Promise<ImageData> {
  const out = printSize(PRINT_ASPECT, 1);
  const max = gl.capabilities.maxTextureSize;
  const ss = Math.max(1, Math.min(PRINT_SUPERSAMPLE, Math.floor(max / Math.max(out.width, out.height))));
  const sw = out.width * ss;
  const sh = out.height * ss;

  const lens = new PerspectiveCamera().copy(camera, false);
  lens.aspect = PRINT_ASPECT;
  lens.fov = printFov(camera.fov, liveAspect, PRINT_ASPECT);
  lens.updateProjectionMatrix();

  const depth = new DepthTexture(sw, sh);
  // Half float and linear, so a spark brighter than white stays brighter than white for the bloom.
  const sceneRT = target(sw, sh, HalfFloatType, LinearFilter, depth);
  // The glow at a half, a quarter and an eighth of the print, each with a spare for the blur's two axes.
  const sizes = [2, 4, 8].map((k) => ({ w: Math.max(1, Math.round(out.width / k)), h: Math.max(1, Math.round(out.height / k)) }));
  const glow = sizes.map(({ w, h }) => target(w, h, HalfFloatType, LinearFilter));
  const spare = sizes.map(({ w, h }) => target(w, h, HalfFloatType, LinearFilter));
  const printRT = target(out.width, out.height, UnsignedByteType, NearestFilter);

  const down = new ShaderMaterial({
    uniforms: {
      tSource: { value: null },
      uTexel: { value: [0, 0] },
      uBright: { value: 1 },
      uThreshold: { value: PRINT_BLOOM_THRESHOLD },
      uSmooth: { value: PRINT_BLOOM_SMOOTH },
    },
    vertexShader: VERT,
    fragmentShader: BLOOM_DOWN_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const blur = new ShaderMaterial({
    uniforms: { tSource: { value: null }, uStep: { value: [0, 0] } },
    vertexShader: VERT,
    fragmentShader: BLOOM_BLUR_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const finish = new ShaderMaterial({
    uniforms: {
      tScene: { value: sceneRT.texture },
      tDepth: { value: depth },
      tBloomA: { value: glow[0].texture },
      tBloomB: { value: glow[1].texture },
      tBloomC: { value: glow[2].texture },
      uTexel: { value: [1 / sw, 1 / sh] },
      uSize: { value: [out.width, out.height] },
      uNear: { value: lens.near },
      uFar: { value: lens.far },
      uBloom: { value: PRINT_BLOOM },
      uSaturation: { value: PRINT_SATURATION },
      uContrast: { value: PRINT_CONTRAST },
      uVignette: { value: PRINT_VIGNETTE },
      uInk: { value: gammaOf(PIGMENT.sumi) },
    },
    vertexShader: VERT,
    fragmentShader: PRINT_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), finish);
  quad.frustumCulled = false;
  const pass = new Scene();
  pass.add(quad);
  const ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const draw = (material: ShaderMaterial, to: WebGLRenderTarget) => {
    quad.material = material;
    gl.setRenderTarget(to);
    gl.clear(true, false, false);
    gl.render(pass, ortho);
  };

  const before = gl.getRenderTarget();
  const autoClear = gl.autoClear;
  const clear = new Color();
  gl.getClearColor(clear);
  const clearAlpha = gl.getClearAlpha();
  try {
    // The composer turns autoClear off; clear by hand, to washi, so nothing is left transparent.
    gl.autoClear = false;
    gl.setClearColor(PIGMENT.washi, 1);
    gl.setRenderTarget(sceneRT);
    gl.clear(true, true, true);
    gl.render(scene, lens);

    // The bloom: down the chain (bright pass first), each step blurred across then up.
    let source = sceneRT;
    for (let i = 0; i < glow.length; i++) {
      down.uniforms.tSource.value = source.texture;
      down.uniforms.uTexel.value = [1 / source.width, 1 / source.height];
      down.uniforms.uBright.value = i === 0 ? 1 : 0;
      draw(down, glow[i]);
      blur.uniforms.tSource.value = glow[i].texture;
      blur.uniforms.uStep.value = [1 / glow[i].width, 0];
      draw(blur, spare[i]);
      blur.uniforms.tSource.value = spare[i].texture;
      blur.uniforms.uStep.value = [0, 1 / glow[i].height];
      draw(blur, glow[i]);
      source = glow[i];
    }

    draw(finish, printRT);
    const pixels = new Uint8Array(out.width * out.height * 4);
    // The copy into a pixel buffer is queued here, before the targets go below.
    const read = gl.readRenderTargetPixelsAsync(printRT, 0, 0, out.width, out.height, pixels);
    return read.then(() => new ImageData(flipRows(pixels, out.width, out.height), out.width, out.height));
  } catch (err) {
    return Promise.reject(err);
  } finally {
    gl.setRenderTarget(before);
    gl.setClearColor(clear, clearAlpha);
    gl.autoClear = autoClear;
    quad.geometry.dispose();
    down.dispose();
    blur.dispose();
    finish.dispose();
    sceneRT.dispose();
    depth.dispose();
    for (const t of [...glow, ...spare]) t.dispose();
    printRT.dispose();
  }
}

/** ImageData to a PNG Blob, through a 2D canvas. */
export function toPng(image: ImageData): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("no 2D context"));
  ctx.putImageData(image, 0, 0);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

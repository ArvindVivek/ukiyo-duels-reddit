// Two instanced particle pools (ink drawn normally, glow added on top) that play every particle's
// whole flight in the vertex shader from the stage clock. Spawning writes one ring-buffer slot per
// particle; a frame only uploads the slots written since the last one and sets one uniform. Dead
// particles collapse off-screen, so a pool never needs compacting.
import {
  AdditiveBlending,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  ShaderMaterial,
  type Object3D,
} from "three";
import type { Quality } from "../contracts";
import type { ParticleInit, ParticleSink } from "./spawn";
import { FX_ORIENTS, FX_SHAPES, type FxShape } from "./spec";

/**
 * Slots per pool. A crit at intensity 3 on high is about 150 particles, the finisher about 235; the
 * whole cut scene of a finishing crit (wind-up, crit, sparks, shockwave, finisher, ko ink) about 385
 * ink and 300 glow, under half of each pool at every quality (pinned in fxSpawn.test), so it never
 * overwrites live particles, with room left for status auras (under 20 a pulse each).
 */
export const POOL_CAPACITY: Record<Quality, number> = { low: 512, medium: 768, high: 1024 };

/**
 * What a KO Print keeps of the effects in flight: the marks on the deck (the ink pool, the rings) and
 * the small gold sparks. The ink in the air (the spray, the pillar, the blots) and the glow rings and
 * embers buried the fallen fighter in a still frame, though they read fine in motion.
 */
export const PRINT_SPARKS: readonly FxShape[] = ["shard", "star"];
const PRINT_KEEP = [
  `abs(aShape.y - ${FX_ORIENTS.indexOf("ground")}.0) < 0.5`,
  `(uInk < 0.5 && (${PRINT_SPARKS.map((s) => `abs(aShape.x - ${FX_SHAPES.indexOf(s)}.0) < 0.5`).join(" || ")}))`,
].join(" || ");

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uInk;
uniform float uPrint;
attribute vec3 aOrigin;
attribute vec3 aVel;
attribute vec4 aTime;   // birth, life, size0, size1
attribute vec4 aColor;  // linear rgb, hdr gain
attribute vec4 aShape;  // shape, orient, gravity, stretch
attribute vec4 aSpin;   // rot0, spin, drag, seed
attribute vec4 aOrbit;  // radius, angular speed, start angle, fade-out start (0-1 of life)
varying vec2 vUv;
varying vec4 vColor;
varying float vAlpha;
varying float vShape;
varying float vSeed;
varying float vAge;

void main() {
  float t = uTime - aTime.x;
  if (t < 0.0 || t > aTime.y || (uPrint > 0.5 && !(${PRINT_KEEP}))) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float u = t / aTime.y;
  float ts = t * 0.001;
  float drag = aSpin.z;
  float k = drag > 0.001 ? (1.0 - exp(-drag * ts)) / drag : ts;
  float kd = drag > 0.001 ? exp(-drag * ts) : 1.0;
  vec3 p = aOrigin + aVel * k - vec3(0.0, 0.5 * aShape.z * ts * ts, 0.0);
  vec3 v = aVel * kd - vec3(0.0, aShape.z * ts, 0.0);
  if (aOrbit.x > 0.0) {
    float a = aOrbit.z + aOrbit.y * ts;
    p += vec3(cos(a), 0.0, sin(a)) * aOrbit.x;
    v += vec3(-sin(a), 0.0, cos(a)) * aOrbit.x * aOrbit.y;
  }
  float grow = 1.0 - (1.0 - u) * (1.0 - u);
  float size = mix(aTime.z, aTime.w, grow);
  float rot = aSpin.x + aSpin.y * ts;
  vec2 corner = position.xy;
  vUv = corner * 2.0;
  vColor = aColor;
  vShape = aShape.x;
  vSeed = aSpin.w;
  vAge = u;
  vAlpha = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(aOrbit.w, 1.0, u));

  float orient = aShape.y;
  if (orient > 1.5) {
    // Stretched along its own motion, as seen on screen: a step a few centimeters along the motion,
    // taken through the perspective, so a streak flying into the screen points at where it is going
    // (the vanishing point) and not straight up the view.
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float speed = length(v);
    vec3 dir = speed > 1e-5 ? v / speed : vec3(0.0, 1.0, 0.0);
    vec4 c0 = projectionMatrix * mv;
    vec4 c1 = projectionMatrix * (modelViewMatrix * vec4(p + dir * 0.05, 1.0));
    vec2 d = c1.xy / max(c1.w, 1e-3) - c0.xy / max(c0.w, 1e-3);
    vec2 sv = vec2(d.x / projectionMatrix[0][0], d.y / projectionMatrix[1][1]);
    float len = length(sv);
    vec2 along = len > 1e-6 ? sv / len : vec2(0.0, 1.0);
    // Side is along turned clockwise, so (side, along) keeps the quad's winding: the mirror image
    // (anticlockwise) flips every streak to its back face, which the front-side material culls.
    vec2 side = vec2(along.y, -along.x);
    mv.xy += side * corner.x * size + along * corner.y * size * aShape.w;
    gl_Position = projectionMatrix * mv;
  } else if (orient > 0.5) {
    // Flat on the deck.
    float c = cos(rot), s = sin(rot);
    vec2 r = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * size;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p + vec3(r.x, 0.015, r.y), 1.0);
  } else {
    float c = cos(rot), s = sin(rot);
    vec2 r = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * size;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    mv.xy += r;
    gl_Position = projectionMatrix * mv;
  }
}
`;

// Shapes by index (spec.ts FX_SHAPES): blot, ring, streak, shard, square, star, puff, leaf, disc, sigil, die.
const FRAGMENT = /* glsl */ `
uniform float uInk;
varying vec2 vUv;
varying vec4 vColor;
varying float vAlpha;
varying float vShape;
varying float vSeed;
varying float vAge;

float hexLines(vec2 p) {
  // Two interlocked triangles and a ring: the hex sigil.
  float r = length(p);
  float a = atan(p.y, p.x);
  float seg = 6.2831853 / 3.0;
  float d1 = r * cos(mod(a, seg) - seg * 0.5);
  float d2 = r * cos(mod(a + seg * 0.5, seg) - seg * 0.5);
  float line = max(1.0 - smoothstep(0.0, 0.05, abs(d1 - 0.42)), 1.0 - smoothstep(0.0, 0.05, abs(d2 - 0.42)));
  line *= step(r, 0.86);
  float ring = 1.0 - smoothstep(0.0, 0.05, abs(r - 0.88));
  return max(line, ring);
}

// Pip spots on a die face, (u, v) across the face in 0-1: the distance to the nearest spot of a face showing n.
float pips(vec2 f, int n) {
  float d = 9.0;
  vec2 c = vec2(0.5);
  if (n == 1 || n == 3 || n == 5) d = min(d, length(f - c));
  if (n >= 2) d = min(d, min(length(f - vec2(0.24, 0.24)), length(f - vec2(0.76, 0.76))));
  if (n >= 4) d = min(d, min(length(f - vec2(0.24, 0.76)), length(f - vec2(0.76, 0.24))));
  if (n == 6) d = min(d, min(length(f - vec2(0.24, 0.5)), length(f - vec2(0.76, 0.5))));
  return d;
}

// Die: a little cube seen corner-on, so it reads as a die at any spin. The quad holds a pointy-top
// hexagon split into three faces (top, right, left) shaded like the stage light, with inked edges
// and real pips; opposite faces add to seven, and a one shows its single red spot as on a Japanese die.
vec4 die(vec2 p, float seed, float ink) {
  const float R = 0.9;
  const float A = R * 0.8660254;
  float ax = abs(p.x);
  float hex = max(ax / A, (0.5 * ax + 0.8660254 * abs(p.y)) / A);
  float alpha = 1.0 - smoothstep(0.94, 1.0, hex);
  int top = 1 + int(floor(fract(seed * 7.13) * 6.0));
  vec2 f;
  float shade;
  int n;
  if (p.y >= 0.57735 * ax) {
    f = vec2(p.y / (R * 0.5) + p.x / A, p.y / (R * 0.5) - p.x / A) * 0.5;
    shade = 1.0;
    n = top;
  } else {
    float x = p.x > 0.0 ? p.x : -p.x;
    float u = x / A;
    f = vec2(u, (R * 0.5 * u - p.y) / R);
    shade = p.x > 0.0 ? 0.8 : 0.62;
    n = p.x > 0.0 ? ((top == 1 || top == 6) ? 2 : 1) : ((top == 3 || top == 4) ? 2 : 3);
  }
  vec3 col = vec3(shade);
  // A one's spot is big and red; the rest are small sumi spots.
  float r = n == 1 ? 0.2 : 0.11;
  float spot = (1.0 - smoothstep(r - 0.03, r, pips(f, n))) * ink;
  col = mix(col, n == 1 ? vec3(0.66, 0.06, 0.03) : vec3(0.05), spot);
  float edge = max(1.0 - smoothstep(0.035, 0.07, min(f.x, f.y)), smoothstep(0.82, 0.88, hex));
  col *= mix(1.0, 0.12, edge * ink);
  return vec4(col, alpha);
}

void main() {
  vec2 p = vUv;
  float r = length(p);
  float a = atan(p.y, p.x);
  int shape = int(vShape + 0.5);
  float alpha = 0.0;
  vec3 col = vColor.rgb;
  if (shape == 0) {
    // Blot: a ragged ink drop.
    float edge = 0.82 + 0.1 * sin(a * 5.0 + vSeed * 40.0) + 0.06 * sin(a * 11.0 + vSeed * 17.0);
    alpha = 1.0 - smoothstep(edge - 0.06, edge, r);
  } else if (shape == 1) {
    // Ring: thins as it spreads.
    float w = mix(0.16, 0.05, vAge);
    alpha = 1.0 - smoothstep(w * 0.5, w, abs(r - 0.82));
  } else if (shape == 2) {
    // Streak: a brush stroke, full near the head (+y) and tapering to the tail. The head closes in a
    // round tip: a square head leaves a step where it overlaps the next streak, and a chain of them
    // (a swing arc) draws a saw edge.
    float w = mix(0.15, 1.0, clamp((p.y + 1.0) * 0.5, 0.0, 1.0)) * sqrt(clamp((1.0 - p.y) / 0.35, 0.0, 1.0));
    alpha = (1.0 - smoothstep(w * 0.7, w, abs(p.x))) * (1.0 - smoothstep(0.85, 1.0, abs(p.y)));
  } else if (shape == 3) {
    // Shard: a lopsided splinter.
    float d = abs(p.x) * (1.7 + vSeed) + abs(p.y);
    alpha = 1.0 - smoothstep(0.86, 0.95, d);
  } else if (shape == 4) {
    // Square: a paper slip or a die, with an inked border.
    float m = max(abs(p.x), abs(p.y));
    alpha = 1.0 - smoothstep(0.8, 0.86, m);
    col *= mix(1.0, 0.18, smoothstep(0.64, 0.72, m) * uInk);
  } else if (shape == 5) {
    // Star: a four-point glint with a hot core.
    float s = sqrt(abs(p.x)) + sqrt(abs(p.y));
    alpha = max(1.0 - smoothstep(0.55, 1.0, s), 1.0 - smoothstep(0.0, 0.35, r));
  } else if (shape == 6) {
    // Puff: a soft lumpy cloud.
    float edge = 0.8 + 0.12 * sin(a * 3.0 + vSeed * 30.0);
    alpha = (1.0 - smoothstep(0.2, edge, r)) * 0.85;
  } else if (shape == 7) {
    // Leaf: an almond.
    float w = (1.0 - p.y * p.y) * 0.45;
    alpha = (1.0 - smoothstep(w * 0.8, w, abs(p.x))) * step(abs(p.y), 1.0);
    col *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.06, abs(p.x)));
  } else if (shape == 8) {
    // Disc: a polished bronze mirror with a highlight and an ink rim.
    alpha = 1.0 - smoothstep(0.84, 0.9, r);
    col *= 1.0 + 0.6 * (1.0 - smoothstep(0.0, 0.25, abs(p.x + p.y - 0.3)));
    col *= mix(1.0, 0.2, smoothstep(0.72, 0.8, r) * uInk);
  } else if (shape == 9) {
    alpha = hexLines(p);
  } else {
    vec4 d = die(p, vSeed, uInk);
    col *= d.rgb;
    alpha = d.a;
  }
  alpha *= vAlpha;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col * vColor.a, alpha);
  #include <colorspace_fragment>
}
`;

class Pool {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly material: ShaderMaterial;
  private readonly attrs: Record<"aOrigin" | "aVel" | "aOrbit" | "aTime" | "aColor" | "aShape" | "aSpin", InstancedBufferAttribute>;
  private next = 0;
  private dirtyFrom = -1;
  private dirtyTo = -1;
  private wrapped = false;

  constructor(readonly capacity: number, glow: boolean) {
    const g = this.geometry;
    g.setAttribute("position", new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const make = (size: number) => new InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(DynamicDrawUsage);
    this.attrs = {
      aOrigin: make(3),
      aVel: make(3),
      aOrbit: make(4),
      aTime: make(4),
      aColor: make(4),
      aShape: make(4),
      aSpin: make(4),
    };
    // Every slot starts dead: born at -inf with no life.
    const time = this.attrs.aTime.array as Float32Array;
    for (let i = 0; i < capacity; i++) time[i * 4] = -1e9;
    for (const [name, attr] of Object.entries(this.attrs)) g.setAttribute(name, attr);
    g.instanceCount = capacity;
    this.material = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uInk: { value: glow ? 0 : 1 }, uPrint: { value: 0 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: glow ? AdditiveBlending : NormalBlending,
    });
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = glow ? 11 : 10;
  }

  write(p: ParticleInit): void {
    const i = this.next;
    this.next = (i + 1) % this.capacity;
    if (this.next === 0) this.wrapped = true;
    const A = this.attrs;
    const put = (attr: InstancedBufferAttribute, ...v: number[]) => (attr.array as Float32Array).set(v, i * attr.itemSize);
    put(A.aOrigin, p.origin[0], p.origin[1], p.origin[2]);
    put(A.aVel, p.vel[0], p.vel[1], p.vel[2]);
    put(A.aOrbit, p.orbitR, p.orbitW, p.orbitA0, p.fade);
    put(A.aTime, p.birth, Math.max(1, p.life), p.size0, p.size1);
    put(A.aColor, p.color[0], p.color[1], p.color[2], p.hdr);
    put(A.aShape, p.shape, p.orient, p.gravity, p.stretch);
    put(A.aSpin, p.rot0, p.spin, p.drag, p.seed);
    if (this.dirtyFrom < 0) this.dirtyFrom = i;
    this.dirtyTo = i;
  }

  /** Upload the slots written since the last frame and set the clock. */
  frame(timeMs: number): void {
    this.material.uniforms.uTime.value = timeMs;
    if (this.dirtyFrom < 0) return;
    const whole = this.wrapped || this.dirtyTo < this.dirtyFrom;
    for (const attr of Object.values(this.attrs)) {
      attr.clearUpdateRanges();
      if (!whole) attr.addUpdateRange(this.dirtyFrom * attr.itemSize, (this.dirtyTo - this.dirtyFrom + 1) * attr.itemSize);
      attr.needsUpdate = true;
    }
    this.dirtyFrom = this.dirtyTo = -1;
    this.wrapped = false;
  }

  /** Draw only what a KO Print keeps (PRINT_SPARKS), or everything again. */
  printOnly(on: boolean): void {
    this.material.uniforms.uPrint.value = on ? 1 : 0;
  }

  /** Kill every particle (a new match, a skipped turn). */
  clear(): void {
    const time = this.attrs.aTime.array as Float32Array;
    for (let i = 0; i < this.capacity; i++) time[i * 4] = -1e9;
    this.attrs.aTime.clearUpdateRanges();
    this.attrs.aTime.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Both pools, as one ParticleSink. */
export class FxPools implements ParticleSink {
  private readonly ink: Pool;
  private readonly glow: Pool;

  constructor(quality: Quality) {
    this.ink = new Pool(POOL_CAPACITY[quality], false);
    this.glow = new Pool(POOL_CAPACITY[quality], true);
  }

  addTo(parent: Object3D): void {
    parent.add(this.ink.mesh, this.glow.mesh);
  }

  emit(p: ParticleInit): void {
    (p.blend === "glow" ? this.glow : this.ink).write(p);
  }

  frame(timeMs: number): void {
    this.ink.frame(timeMs);
    this.glow.frame(timeMs);
  }

  setPrintOnly(on: boolean): void {
    this.ink.printOnly(on);
    this.glow.printOnly(on);
  }

  clear(): void {
    this.ink.clear();
    this.glow.clear();
  }

  dispose(): void {
    this.ink.mesh.removeFromParent();
    this.glow.mesh.removeFromParent();
    this.ink.dispose();
    this.glow.dispose();
  }
}

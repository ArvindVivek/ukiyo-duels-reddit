// Wards: the shields of light a guard card throws up as a blow lands (fx/spec.ts WardSpec, cued as
// `guard:<sig>`). A `cap` is a curved plate of light held out in front of the guard's chest, facing the
// blow: the gauntlets' energy shield (owner, 2026-10-27: "a glowing halo shield ... like iron man"). A
// `dome` closes over the whole fighter: the temple bell rings one, the turtle shell grows one. Each is
// one additive mesh with a fresnel rim, a hex or ring pattern, and a ripple out from the struck point.
// Particles can't draw this: a shield needs a surface you can see the fighter through.
import { AdditiveBlending, Color, DoubleSide, Mesh, Quaternion, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import type { Side } from "./contracts";
import { GUARD_LEAD, type WardSpec } from "./fx/spec";

type Vec3 = [number, number, number];

/** The cap's angular half-width (radians): a shallow plate, not a bowl. */
const CAP_THETA = 0.75;
/** How far in front of the chest the cap's apex stands (meters). */
const CAP_REACH = 0.55;
/** The dome's height over its radius: tall enough to close over a standing fighter's hat. */
const DOME_HEIGHT = 1.95;
/** Rising from nothing to full size before the blow (ms), and the ripple's run after it. */
const GROW_MS = 160;
const RIPPLE_MS = 450;
const FADE_MS = 300;

const VERTEX = /* glsl */ `
varying vec3 vLocal;
varying vec3 vN;
varying vec3 vView;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vView = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uRim;
uniform vec3 uImpact;
uniform float uAlpha;
uniform float uHit;
uniform float uShape;
uniform float uPattern;
uniform float uTime;
varying vec3 vLocal;
varying vec3 vN;
varying vec3 vView;

// Distance to the nearest edge of a hex cell (0 on the edge).
float hexEdge(vec2 p) {
  p.x *= 1.1547;
  p.y += mod(floor(p.x), 2.0) * 0.5;
  p = abs(fract(p) - 0.5);
  return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0);
}

void main() {
  bool cap = uShape < 0.5;
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 2.2);
  vec2 q = cap ? vLocal.xz * 5.5 : vec2(atan(vLocal.z, vLocal.x) * 2.6, vLocal.y * 5.0);
  float line;
  if (uPattern < 0.5) {
    line = 1.0 - smoothstep(0.0, 0.09, hexEdge(q));
  } else {
    float r = cap ? length(vLocal.xz) * 7.0 : vLocal.y * 7.0;
    // A thin bright band where each period wraps (w near 1); the rest of the period stays see-through.
    float w = abs(fract(r - uTime * 0.0012) - 0.5) * 2.0;
    line = smoothstep(0.8, 0.93, w);
  }
  // The ripple runs out from the struck point once the blow lands (uHit 0..1; below 0 before it).
  float d = distance(normalize(vLocal), uImpact);
  float on = step(0.0, uHit);
  float h = clamp(uHit, 0.0, 1.0);
  float ripple = on * exp(-pow((d - h * 2.2) * 7.0, 2.0)) * (1.0 - h);
  float flare = on * exp(-d * 3.5) * pow(1.0 - h, 2.0);
  // Soft edges: the cap's rim and the dome's foot fade instead of cutting off.
  float edge = cap ? smoothstep(${Math.cos(CAP_THETA).toFixed(4)}, ${(Math.cos(CAP_THETA) + 0.14).toFixed(4)}, vLocal.y)
                   : smoothstep(0.0, 0.18, vLocal.y);
  vec3 col = uColor * (0.12 + fres * 0.8) + uRim * (line * (0.35 + fres * 0.5 + ripple * 1.6) + ripple * 0.9 + flare * 1.4 + fres * 0.35);
  float a = edge * uAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}
`;

interface Live {
  mesh: Mesh;
  mat: ShaderMaterial;
  spec: WardSpec;
  at: number;
  side: Side;
  foe: Side;
}

/** Where the wards stand: a fighter's chest and spot (feet on the deck), world space. */
export interface WardPlaces {
  chest(side: Side, out: Vec3): Vec3;
  spot(side: Side): Readonly<Vec3>;
}

const UP = new Vector3(0, 1, 0);
const dir = new Vector3();
const q = new Quaternion();
const chest: Vec3 = [0, 0, 0];
const foeChest: Vec3 = [0, 0, 0];

function easeOutBack(t: number): number {
  const c = 1.6;
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

/** The envelope at `t` ms after the cue: [alpha, scale, hit progress (below 0 before contact)]. */
export function wardEnvelope(spec: WardSpec, t: number): [number, number, number] {
  if (t < 0 || t > spec.lifeMs) return [0, 0, -1];
  const grow = Math.min(1, t / GROW_MS);
  const scale = 0.55 + 0.45 * easeOutBack(grow);
  const hit = t < GUARD_LEAD ? -1 : Math.min(1, (t - GUARD_LEAD) / RIPPLE_MS);
  const rise = 0.55 + 0.45 * Math.min(1, t / GUARD_LEAD);
  const boost = hit >= 0 ? 1 + 0.5 * (1 - hit) : 1;
  const fade = Math.min(1, (spec.lifeMs - t) / FADE_MS);
  return [Math.min(1.4, rise * boost) * Math.max(0, fade), scale, hit];
}

export class Wards {
  private readonly cap = new SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, CAP_THETA);
  private readonly dome = new SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  private readonly live: Live[] = [];
  private hidden = false;

  constructor(private readonly parent: { add(m: Mesh): unknown }) {}

  /** Raise `spec` round `side` against `foe`, cued at stage ms `at` (the blow lands GUARD_LEAD later). */
  spawn(spec: WardSpec, at: number, side: Side, foe: Side): void {
    const mat = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(spec.color) },
        uRim: { value: new Color(spec.rim) },
        uImpact: { value: new Vector3(0, 1, 0) },
        uAlpha: { value: 0 },
        uHit: { value: -1 },
        uShape: { value: spec.shape === "cap" ? 0 : 1 },
        uPattern: { value: spec.pattern === "hex" ? 0 : 1 },
        uTime: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    const mesh = new Mesh(spec.shape === "cap" ? this.cap : this.dome, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 12;
    mesh.visible = false;
    this.parent.add(mesh);
    this.live.push({ mesh, mat, spec, at, side, foe });
  }

  /** Place and time every ward at stage ms `now`; a spent one is taken back out. */
  frame(now: number, places: WardPlaces): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const w = this.live[i];
      const t = now - w.at;
      if (t > w.spec.lifeMs) {
        this.drop(i);
        continue;
      }
      const [alpha, scale, hit] = wardEnvelope(w.spec, t);
      w.mesh.visible = !this.hidden && alpha > 0;
      if (!w.mesh.visible) continue;
      const u = w.mat.uniforms;
      u.uAlpha.value = alpha;
      u.uHit.value = hit;
      u.uTime.value = now;
      places.chest(w.side, chest);
      places.chest(w.foe, foeChest);
      dir.set(foeChest[0] - chest[0], 0, foeChest[2] - chest[2]);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      dir.normalize();
      const R = w.spec.radius * scale;
      if (w.spec.shape === "cap") {
        // The pole faces the blow; the sphere's center sits behind the apex so the plate curves round the guard.
        q.setFromUnitVectors(UP, dir);
        w.mesh.quaternion.copy(q);
        const apexX = chest[0] + dir.x * CAP_REACH;
        const apexZ = chest[2] + dir.z * CAP_REACH;
        w.mesh.position.set(apexX - dir.x * R, chest[1], apexZ - dir.z * R);
        w.mesh.scale.setScalar(R);
        (u.uImpact.value as Vector3).set(0, 1, 0);
      } else {
        const s = places.spot(w.side);
        w.mesh.quaternion.identity();
        w.mesh.position.set(s[0], s[1], s[2]);
        w.mesh.scale.set(R, R * DOME_HEIGHT, R);
        (u.uImpact.value as Vector3).set(dir.x, 0.55, dir.z).normalize();
      }
    }
  }

  get count(): number {
    return this.live.length;
  }

  /** Hide every ward (a KO Print keeps only what a still frame can carry), or show them again. */
  setHidden(on: boolean): void {
    this.hidden = on;
    if (on) for (const w of this.live) w.mesh.visible = false;
  }

  clear(): void {
    for (let i = this.live.length - 1; i >= 0; i--) this.drop(i);
  }

  dispose(): void {
    this.clear();
    this.cap.dispose();
    this.dome.dispose();
  }

  private drop(i: number): void {
    const w = this.live[i];
    w.mesh.removeFromParent();
    w.mat.dispose();
    this.live.splice(i, 1);
  }
}

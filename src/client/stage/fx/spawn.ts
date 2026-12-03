// Turns one fx cue into particles: pure maths from an FxSpec and where the fighters stand. Every
// particle's whole flight is decided here, at birth (origin, velocity, drag, gravity, orbit); the
// pool's vertex shader then plays it from the stage clock, so nothing moves on the CPU per frame.
import type { Quality } from "../contracts";
import { hexToLinear } from "../palette";
import { emitterCount, FX_ORIENTS, FX_SHAPES, INTENSITY_SIZE, REDUCED_LIFE, type Emitter, type FxSpec } from "./spec";

export type Vec3 = [number, number, number];

/** World positions for every anchor, plus the blow's direction. */
export interface FxAnchors {
  from: Vec3;
  fromHead: Vec3;
  fromGround: Vec3;
  fromHand: Vec3;
  hit: Vec3;
  hitHead: Vec3;
  hitGround: Vec3;
  mid: Vec3;
  /** Unit horizontal direction from `from` to the hit (the fighter's facing for self effects). */
  dir: Vec3;
}

export interface SpawnContext {
  /** Stage-clock ms of the cue. */
  at: number;
  anchors: FxAnchors;
  intensity: 1 | 2 | 3;
  quality: Quality;
  reducedMotion: boolean;
  seed: number;
  /**
   * Which half of an ability's scene this cue draws: the cast on the caster, or the aimed flight
   * and landing (see Emitter.aimed). Unset, or a spec with no aimed layer, draws every emitter.
   */
  aim?: "cast" | "aimed";
}

/** One particle's whole life. The sink copies it out; the object is reused between calls. */
export interface ParticleInit {
  blend: "ink" | "glow";
  origin: Vec3;
  vel: Vec3;
  birth: number;
  life: number;
  size0: number;
  size1: number;
  /** Linear RGB. */
  color: Vec3;
  hdr: number;
  shape: number;
  orient: number;
  gravity: number;
  stretch: number;
  rot0: number;
  spin: number;
  drag: number;
  seed: number;
  orbitR: number;
  orbitW: number;
  orbitA0: number;
  /** Fraction of life after which it fades out. */
  fade: number;
}

export interface ParticleSink {
  emit(p: ParticleInit): void;
}

/** A tiny seeded generator (mulberry32): the same cue always throws the same splash. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a, for seeding from an fx id. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const linearCache = new Map<string, Vec3>();
function linear(hex: string): Vec3 {
  let c = linearCache.get(hex);
  if (!c) linearCache.set(hex, (c = hexToLinear(hex)));
  return c;
}

function anchorOf(e: Emitter, a: FxAnchors): Vec3 {
  switch (e.at) {
    case "from": return a.from;
    case "from-head": return a.fromHead;
    case "from-ground": return a.fromGround;
    case "from-hand": return a.fromHand;
    case "hit": return a.hit;
    case "hit-head": return a.hitHead;
    case "hit-ground": return a.hitGround;
    case "mid": return a.mid;
  }
}

const scratch: ParticleInit = {
  blend: "ink",
  origin: [0, 0, 0],
  vel: [0, 0, 0],
  birth: 0,
  life: 1,
  size0: 0,
  size1: 0,
  color: [0, 0, 0],
  hdr: 1,
  shape: 0,
  orient: 0,
  gravity: 0,
  stretch: 1,
  rot0: 0,
  spin: 0,
  drag: 0,
  seed: 0,
  orbitR: 0,
  orbitW: 0,
  orbitA0: 0,
  fade: 0.55,
};

/**
 * A fluttering petal's sway: the radius of the small circle it swings round, in meters, and how fast,
 * in radians per second. A real petal rocks about once or twice a second over a hand's width; wider
 * or faster reads as a swarm of insects.
 */
export const FLUTTER_SWAY_M = [0.08, 0.2] as const;
export const FLUTTER_RATE = [2.5, 4.5] as const;

const set = (v: Vec3, x: number, y: number, z: number) => {
  v[0] = x;
  v[1] = y;
  v[2] = z;
};

/** Emit every particle of `spec` for one cue. Returns how many were emitted. */
export function spawnFx(spec: FxSpec, ctx: SpawnContext, sink: ParticleSink): number {
  const rng = mulberry32(ctx.seed);
  const a = ctx.anchors;
  const [dx, , dz] = a.dir;
  // The attacker's right (dir × up) and up: the plane a swing arc is drawn in.
  const rx = -dz;
  const rz = dx;
  const sizeK = INTENSITY_SIZE[ctx.intensity - 1];
  const lifeK = ctx.reducedMotion && !spec.loop ? REDUCED_LIFE : 1;
  const p = scratch;
  let total = 0;
  let split = false;
  if (ctx.aim) for (const e of spec.emitters) if (e.aimed) split = true;
  const wantAimed = ctx.aim === "aimed";

  for (const e of spec.emitters) {
    if (split && !!e.aimed !== wantAimed) continue;
    const n = emitterCount(e, ctx.intensity, ctx.quality, ctx.reducedMotion);
    const at = anchorOf(e, a);
    const speed = e.speed ?? 0;
    const spread = e.spread ?? 0;
    const radius = e.radius ?? 0;
    const shape = FX_SHAPES.indexOf(e.shape);
    const orient = FX_ORIENTS.indexOf(e.orient ?? "billboard");
    for (let i = 0; i < n; i++) {
      const f = n > 1 ? i / (n - 1) : 0;
      const jitter = n > 1 ? 0.8 + rng() * 0.4 : 1;
      const life = (typeof e.life === "number" ? e.life : e.life[0] + rng() * (e.life[1] - e.life[0])) * lifeK;
      const ordered = e.motion === "arc" || e.motion === "line" || e.motion === "back";
      p.blend = e.blend;
      p.birth = ctx.at + (e.delay ?? 0) + (e.stagger ? (ordered ? f : rng()) * e.stagger : 0);
      p.life = life;
      p.size0 = e.size * sizeK * jitter;
      p.size1 = p.size0 * (e.grow ?? 1);
      p.shape = shape;
      p.orient = orient;
      p.gravity = e.gravity ?? 0;
      p.stretch = e.stretch ?? 1;
      p.drag = e.drag ?? 0;
      p.rot0 = rng() * Math.PI * 2;
      p.spin = e.spin ? e.spin * (n > 1 ? (0.7 + rng() * 0.6) * (rng() < 0.5 ? -1 : 1) : 1) : 0;
      p.seed = rng();
      p.orbitR = 0;
      p.orbitW = 0;
      p.orbitA0 = 0;
      p.fade = 0.55;
      const c = linear(e.colors[n > 1 ? Math.floor(rng() * e.colors.length) : 0]);
      set(p.color, c[0], c[1], c[2]);
      p.hdr = e.glow ?? 1;
      const jx = (rng() - 0.5) * spread;
      const jy = (rng() - 0.5) * spread;
      const jz = (rng() - 0.5) * spread;
      const s = speed * (n > 1 ? 0.6 + rng() * 0.4 : 1);

      switch (e.motion) {
        case "burst": {
          // A uniform direction on the sphere.
          const u = rng() * 2 - 1;
          const t = rng() * Math.PI * 2;
          const q = Math.sqrt(1 - u * u);
          set(p.origin, at[0], at[1], at[2]);
          set(p.vel, q * Math.cos(t) * s, u * s, q * Math.sin(t) * s);
          break;
        }
        case "spray": {
          // A cone along the blow, tipped a little upward so the ink arcs before it falls.
          const t = rng() * Math.PI * 2;
          const cone = spread * Math.sqrt(rng());
          const along = Math.cos(cone);
          const off = Math.sin(cone);
          const ox = Math.cos(t) * off;
          const oy = Math.sin(t) * off;
          set(p.origin, at[0], at[1], at[2]);
          set(p.vel, (dx * along + rx * ox) * s, (oy + 0.25) * s, (dz * along + rz * ox) * s);
          break;
        }
        case "rise":
        case "fall":
        case "radial": {
          const t = rng() * Math.PI * 2;
          const r = radius * Math.sqrt(rng());
          const band = (e.rise ?? 0) * (e.motion === "fall" ? 1 : rng());
          set(p.origin, at[0] + Math.cos(t) * r + jx, at[1] + band, at[2] + Math.sin(t) * r + jz);
          if (e.motion === "rise") set(p.vel, jx * 0.5, s, jz * 0.5);
          else if (e.motion === "fall") set(p.vel, 0, -s, 0);
          else set(p.vel, Math.cos(t) * s, 0, Math.sin(t) * s);
          break;
        }
        case "arc": {
          const [a0, a1] = e.arc ?? [2.2, -0.9];
          const ang = a0 + (a1 - a0) * f;
          const cs = Math.cos(ang);
          const sn = Math.sin(ang);
          const sweep = Math.sign(a1 - a0) || 1;
          // On the circle in the (right, up) plane, pulled back toward the attacker a touch.
          set(p.origin, at[0] + rx * cs * radius - dx * 0.15, at[1] + sn * radius, at[2] + rz * cs * radius - dz * 0.15);
          // Along the circle's tangent, the way the blade sweeps.
          set(p.vel, -rx * sn * s * sweep, cs * s * sweep, -rz * sn * s * sweep);
          break;
        }
        case "line": {
          const h = a.fromHand;
          const t = a.hit;
          // Laid on the flight's arc (a parabola `loft` high at its middle), tipped along its slope.
          const loft = spec.loft ?? 0;
          const run = Math.hypot(t[0] - h[0], t[2] - h[2]) || 1;
          const lift = 4 * loft * f * (1 - f);
          set(p.origin, h[0] + (t[0] - h[0]) * f + jx, h[1] + (t[1] - h[1]) * f + lift + jy, h[2] + (t[2] - h[2]) * f + jz);
          set(p.vel, dx * s, ((t[1] - h[1]) / run + (4 * loft * (1 - 2 * f)) / run) * s, dz * s);
          break;
        }
        case "travel":
        case "back": {
          const src = e.motion === "travel" ? a.fromHand : a.hit;
          const dst = e.motion === "travel" ? a.hit : a.from;
          const secs = Math.max(0.03, (spec.travelMs ?? life) / 1000);
          set(p.origin, src[0] + jx, src[1] + jy, src[2] + jz);
          // A shot (or a drain) rises and falls back onto its target: launched up at 4·loft/T under a
          // pull of 8·loft/T², it peaks `loft` high at half time and is back on the line as it lands.
          const loft = spec.loft ?? 0;
          set(p.vel, (dst[0] - src[0]) / secs, (dst[1] - src[1]) / secs + (4 * loft) / secs, (dst[2] - src[2]) / secs);
          p.drag = 0;
          p.gravity = (8 * loft) / (secs * secs);
          // A projectile stays solid until it lands; a drain's drops stay seen until they reach the drinker.
          p.fade = e.motion === "travel" ? 0.94 : 0.85;
          break;
        }
        case "orbit": {
          const r = Math.max(0.05, radius);
          set(p.origin, at[0], at[1] + ((e.rise ?? 0) * (rng() - 0.5)), at[2]);
          set(p.vel, 0, 0.15, 0);
          p.orbitR = r;
          p.orbitW = (speed || 3) / r;
          p.orbitA0 = (i / n) * Math.PI * 2 + rng() * 0.3;
          break;
        }
        case "gather": {
          // Born on a shell around the anchor (squashed in height, so little starts under the deck)
          // and flown straight in at the speed that lands it on the anchor at the end of its life.
          const u = rng() * 2 - 1;
          const t = rng() * Math.PI * 2;
          const q = Math.sqrt(1 - u * u);
          const r = radius * (0.85 + rng() * 0.3);
          const ox = q * Math.cos(t) * r;
          const oy = u * 0.6 * r;
          const oz = q * Math.sin(t) * r;
          const secs = life / 1000;
          set(p.origin, at[0] + ox, at[1] + oy, at[2] + oz);
          set(p.vel, -ox / secs, -oy / secs, -oz / secs);
          p.drag = 0;
          p.gravity = 0;
          // Seen nearly all the way in; it fades only as it arrives.
          p.fade = 0.85;
          break;
        }
        case "flutter": {
          // A petal: born over a disc, in a band from about half to all of `rise` up, falling slowly
          // with a little drift to one side while it swings round its own small circle.
          const t = rng() * Math.PI * 2;
          const r = radius * Math.sqrt(rng());
          const band = (e.rise ?? 1) * (0.55 + rng() * 0.45);
          const drift = s * 0.3 * (0.5 + rng() * 0.5);
          set(p.origin, at[0] + Math.cos(t) * r + jx, at[1] + band, at[2] + Math.sin(t) * r + jz);
          set(p.vel, rx * drift, -s, rz * drift);
          p.orbitR = FLUTTER_SWAY_M[0] + rng() * (FLUTTER_SWAY_M[1] - FLUTTER_SWAY_M[0]);
          p.orbitW = (FLUTTER_RATE[0] + rng() * (FLUTTER_RATE[1] - FLUTTER_RATE[0])) * (rng() < 0.5 ? -1 : 1);
          p.orbitA0 = rng() * Math.PI * 2;
          p.fade = 0.7;
          break;
        }
        case "still": {
          set(p.origin, at[0] + jx, at[1] + jy, at[2] + jz);
          set(p.vel, 0, 0, 0);
          break;
        }
      }
      sink.emit(p);
      total++;
    }
  }
  return total;
}

/** Camera trauma an fx adds: shake × 0.6 / 0.8 / 1 by intensity, none in reduced motion. */
export function fxTrauma(spec: FxSpec, intensity: 1 | 2 | 3, reducedMotion: boolean): number {
  if (reducedMotion || !spec.shake) return 0;
  return spec.shake * [0.6, 0.8, 1][intensity - 1];
}

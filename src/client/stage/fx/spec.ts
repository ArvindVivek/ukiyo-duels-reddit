// What every FxId looks like (PLAN 7.3): a pure table of particle emitters, drawn by fx/pool.ts.
// Ink, never blood: hits are sumi splashes, crits gold ink, venom green, frost pale blue. Every
// Ability and every Gilded perk has its own look; they share families only in color (Gilded is
// all gold) and never in shape and motion together.
//
// Timing: an fx cue fires when its blow STARTS (trails, projectiles) or when it lands (everything
// on the target). A blow lands TIMELINE_MS.impact (380 ms) after it starts, so trails delay to it.
// The duel plays slowly enough to follow each blow (read 1.2 s, stagger 1.1 s), so splashes and
// trails live about half a second or more: long enough to see, gone before the next blow lands.
import type { FighterStatus, FxId, GuardSig, MendSig } from "../contracts";
import type { GildedPerk } from "../../../shared/engine/types";
import type { SpecialId } from "../../../shared/engine/turns";
import { ABILITY_BASE } from "../../../shared/engine/turns";
import { PERK_LABEL, TIMELINE_MS } from "../../../shared/engine/timeline";
import { PIGMENT as P } from "../palette";

export type FxBlend = "ink" | "glow";
export const FX_SHAPES = ["blot", "ring", "streak", "shard", "square", "star", "puff", "leaf", "disc", "sigil", "die"] as const;
export type FxShape = (typeof FX_SHAPES)[number];
/** billboard faces the camera; ground lies flat on the deck; velocity stretches along its motion. */
export type FxOrient = "billboard" | "ground" | "velocity";
export const FX_ORIENTS: readonly FxOrient[] = ["billboard", "ground", "velocity"];
/**
 * Where an emitter is anchored. `from` is the cue's `from` side; `hit` is its `to` side when it
 * has one, else `from` again (a heal, a ward). `-hand` is just in front of the fighter's chest.
 */
export type FxAnchor = "from" | "from-head" | "from-ground" | "from-hand" | "hit" | "hit-head" | "hit-ground" | "mid";
export type FxMotion =
  /** Every direction. */
  | "burst"
  /** A cone along the blow (from → hit), `spread` its half-angle. */
  | "spray"
  /** Up from a disc of `radius`. */
  | "rise"
  /** Down from `rise` meters above, over a disc of `radius`. */
  | "fall"
  /** Outward along the deck. */
  | "radial"
  /** Along an arc of `radius` around the anchor, across the blow, swept over `stagger` ms. */
  | "arc"
  /** Laid along the line from the hand to the hit, front to back over `stagger` ms. */
  | "line"
  /** Flies from the hand to the hit in the spec's `travelMs`. */
  | "travel"
  /** Flies from the hit back to the `from` fighter (a drain). */
  | "back"
  /** Circles the anchor. */
  | "orbit"
  /** Inward from a shell of `radius`, arriving on the anchor as it dies (power drawn in). */
  | "gather"
  /** Drifts down from `rise` meters above a disc of `radius` at `speed`, swaying on a small circle (a petal). */
  | "flutter"
  /** Stays where it is born. */
  | "still";

export interface Emitter {
  blend: FxBlend;
  shape: FxShape;
  orient?: FxOrient;
  at: FxAnchor;
  motion: FxMotion;
  /** Particles at intensity 1 on high quality. */
  count: number;
  /** ms, or a [min, max] range. */
  life: number | readonly [number, number];
  /** Starting size in meters. */
  size: number;
  /** End size over start size. */
  grow?: number;
  /** Length over width, for velocity-oriented streaks. */
  stretch?: number;
  /** Meters per second. */
  speed?: number;
  /** Cone half-angle in radians (spray), or position jitter in meters (everything else). */
  spread?: number;
  /** Spawn disc, orbit or arc radius in meters. */
  radius?: number;
  /** Height above the anchor for `fall`; height band for `orbit` and `rise`. */
  rise?: number;
  /** Meters per second squared, downward. */
  gravity?: number;
  /** Velocity decay per second. */
  drag?: number;
  /** Radians per second. */
  spin?: number;
  /** ms after the cue. */
  delay?: number;
  /** Births spread over this many ms. */
  stagger?: number;
  /** Arc angles in radians, start and end (0 = the attacker's right, π/2 = straight up). */
  arc?: readonly [number, number];
  colors: readonly string[];
  /** Color gain on the glow layer. Above about 1.3 it reaches the bloom threshold. */
  glow?: number;
  /**
   * An ability's aimed layer: its flight and its landing. A `special:*` cue that names whom the
   * ability lands on (`to`, the caster for a self buff) draws only these; the cue without `to` draws
   * only the rest, the cast on the caster. A spec with no aimed layer draws whole either way.
   */
  aimed?: true;
}

export type FxFamily = "trail" | "projectile" | "impact" | "guard" | "status" | "mend" | "burst" | "ability" | "gilded" | "cine";

export interface FxSpec {
  family: FxFamily;
  emitters: readonly Emitter[];
  /** Camera trauma (0-1) added at intensity 3; lower intensities take less. Ignored in reduced motion. */
  shake?: number;
  /** Screen-edge ink wash (0-1), the crit's print-wide splash. */
  wash?: number;
  /** Projectile flight time, hand to target. */
  travelMs?: number;
  /** How far a projectile's (or a drain's) flight rises above the straight line at its middle, in meters. */
  loft?: number;
  /**
   * A body aura re-spawned every STATUS_PULSE_MS while a status holds. Reduced motion thins it but
   * keeps its lives: shortened, the pulses would stop overlapping and the aura would blink.
   */
  loop?: boolean;
  /** A shield of light raised round the guard as the blow meets it (wards.ts), drawn with the particles. */
  ward?: WardSpec;
}

/**
 * A ward: a `cap` is a curved plate held out in front of the guard's chest (the gauntlets' energy shield),
 * a `dome` closes over the whole fighter (the bell, the shell). It rises over the GUARD_LEAD before the
 * blow, flares and ripples from the struck point as it lands, and fades out by `lifeMs`.
 */
export interface WardSpec {
  shape: "cap" | "dome";
  color: string;
  /** The bright rim (fresnel) color. */
  rim: string;
  /** Hex cells, or rings rippling down from the crown. */
  pattern: "hex" | "rings";
  /** Meters: the cap's sphere radius (its curve) or the dome's radius. */
  radius: number;
  lifeMs: number;
}

/** When a projectile leaves the hand (the throw and shoot clips loose at about 150 ms). */
const RELEASE = 150;
/** The impact: blow start to blow landing. An arrow or kunai flies the rest of it, about 230 ms. */
const IMPACT = TIMELINE_MS.impact;
/**
 * The crossbow holds its shouldered aim for a beat (about 270 ms after it comes up) before the bolt
 * leaves, so its shot is read as a sighted one, not a flick; the bolt then flies 150 ms, quicker than
 * an arrow's 230 but long enough to follow (at 70 ms it was two frames and never seen). It lands at
 * BOLT_LANDS, not IMPACT: the director lands the hit there and moves the beat's later blows back by
 * the difference, inside the beat's read time, so the engine's beat lengths (and the playback budget)
 * are unchanged. The crossbow clip (poses.ts) kicks on BOLT_RELEASE.
 * The director cues projectile-bolt on the release itself, not at the blow's start like the other
 * shots: the hand anchor is read when a cue fires, and at the blow's start the bow is still low.
 */
export const BOLT_RELEASE = 330;
export const BOLT_LANDS = 480;
/**
 * A shot's arc over its flight. From the near seat the camera looks along the line of fire, so a
 * straight shot hides behind the shooter's own arm and hat and then lands on the target's dark coat;
 * half a meter of rise lifts the middle of the flight clear of the hat, against the pale deck.
 */
const SHOT_LOFT = 0.5;

/**
 * A crit's skid (poses.ts hit-crit): the feet come down about 310 ms after the blow lands and slide
 * back until about 550 ms. The dust is kicked up over that window, along the blow, so it trails the
 * feet; the clip's key times are pinned against these in fxSpec.test.
 */
export const CRIT_SKID_MS = 300;
export const CRIT_SKID_LEN_MS = 240;

/**
 * A hit's white flash disc: about five frames, gone before the blot behind it has opened, so it
 * reads as the moment of contact and never as a light left on (the crit cut's own negative flash,
 * the "impact" cue, is about 70 ms too).
 */
const FLASH_MS = 80;
/**
 * The crit wind-up's aura is drawn in over the whole held coil (TIMELINE_MS.windup, 750 ms) and is
 * all gathered by the moment the swing starts. Pinned in fxSpec.test.
 */
export const WINDUP_AURA_MS = TIMELINE_MS.windup;
/**
 * Petals keep drifting through most of the victory cut scene (TIMELINE_MS.verdict, 3.4 s) and are
 * gone half a second before the results screen, so they never hang over it. Pinned in fxSpec.test.
 */
export const VICTORY_PETALS_MS = TIMELINE_MS.verdict - 500;
/**
 * A lasting status (poison, hex, oath…) re-spawns its `status:*` pulse this often while it holds:
 * slow enough to read as a body aura, not a flicker, and each pulse lives a little longer than this
 * so the loop never shows a gap.
 */
export const STATUS_PULSE_MS = 1_400;
/**
 * A status pulse births its particles over most of the pulse, not all at once, so the aura streams
 * steadily; its last particle dies by this long after the cue, past the next pulse (no gap) and well
 * short of the one after it (never more than two pulses stacked). Pinned in fxSpec.test.
 */
const STATUS_SPREAD = 1_000;
export const STATUS_PULSE_END_MS = 2_000;
/**
 * The lifesteal ribbon's flight, hit to drinker: slow enough to follow the life being drawn across,
 * still home before the healed number has been read. Each drop flies for its own life, so it
 * arrives as it dies; the heal bloom opens on the drinker as the ribbon's head lands.
 */
const DRAIN_FLIGHT = [760, 860] as const;
/** When the ribbon's head reaches the drinker: the director lands the heal number then. */
export const DRAIN_LANDS_MS = DRAIN_FLIGHT[0];
/** How high the ribbon arches over the straight line at its middle, clear of both fighters' arms. */
const DRAIN_LOFT = 0.45;
/**
 * Each ability's flight, in ms from its aimed cue (the release, the snap, the horn's blast) to the
 * moment it lands on whom it is for: its landing layers wait this long, and the director lands the
 * reaction, the number and the words on it (client/three/abilityScenes.ts). A thrown Firecracker or
 * Poison Vial is lobbed (loft) and slow enough to follow across the deck; a hex's thread and a frost
 * gust are quicker and flat; a self buff closes on the body (Iron Vow's plates, the smoke bomb's drop)
 * or lands at once (Focus, Whetstone, the Lucky Charm). Pinned against the specs in fxSpec.test.
 */
export const ABILITY_FLIGHT: Readonly<Record<SpecialId, number>> = {
  gamble: 0,
  whetstone: 0,
  "second-wind": 450,
  focus: 0,
  smoke: 250,
  "iron-will": 0,
  "battle-cry": 300,
  oath: 260,
  poison: 500,
  "loaded-die": 0,
  mirror: 300,
  firecracker: 560,
  ox: 0,
  frost: 440,
  hex: 380,
};
/** A lobbed Firecracker's rise over the straight line: a high toss, clear of both hats, read from either seat. */
const FIRECRACKER_LOFT = 0.9;
/** A Poison Vial is tossed a little flatter than the Firecracker, still well clear of the arm. */
const POISON_LOFT = 0.7;

type BaseFxId = Exclude<FxId, `special:${string}` | `gilded:${string}` | `status:${string}` | `guard:${string}` | `mend:${string}`>;

/** Swing-arc streaks stop within s/8 meters (about 0.17 m at 1.4 m/s), so the arc stays a curve. */
const ARC_DRAG = 8;
/**
 * A swing arc is swept over the last half of the blow (ARC_FROM to the landing): the blade is seen
 * coming round and the stroke is whole the moment it lands, then lingers about half a second.
 */
const ARC_FROM = Math.round(IMPACT * 0.52);
const ARC_SWEEP = IMPACT - ARC_FROM;
/**
 * A Gilded twin's second cut is swept this long (about trail-slash's own sweep): quick, since it
 * follows a blow that already landed, and still long enough to see it cross the first. The director
 * lands the twin's number when it is whole.
 */
export const TWIN_CUT_MS = 120;

const BASE: Readonly<Record<BaseFxId, FxSpec>> = {
  // ---- trails and projectiles ---------------------------------------------------------------------
  // Swing arcs are many short streaks laid along a circle. A long straight streak sticks out past the
  // curve at both ends, so a few long ones draw a saw edge; more, shorter ones draw a smooth stroke.
  // ARC_DRAG keeps each one on the circle: it flies off along the tangent, so without drag the older
  // streaks drift outward and fan into teeth.
  "trail-slash": {
    family: "trail",
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "arc", count: 34, life: [420, 600], size: 0.15, stretch: 2.6, speed: 1.4, drag: ARC_DRAG, radius: 0.76, delay: ARC_FROM, stagger: ARC_SWEEP, arc: [2.3, -0.8], colors: [P.sumi, P.sumi, P.sumiSoft] },
      // The edge's glint along the ink: thin and washi-warm, since overlapping white streaks summed into a
      // solid white crescent in a crit's close-up. A few gold flecks ride it for color.
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "arc", count: 10, life: 340, size: 0.035, stretch: 6, speed: 1.6, drag: ARC_DRAG, radius: 0.7, delay: ARC_FROM + 10, stagger: ARC_SWEEP - 10, arc: [2.3, -0.8], colors: [P.washi, P.washi, P.goldLight], glow: 1.2 },
    ],
  },
  "trail-heavy": {
    family: "trail",
    shake: 0.3,
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "arc", count: 26, life: [440, 600], size: 0.21, stretch: 2.2, speed: 1.2, drag: ARC_DRAG, radius: 0.9, delay: ARC_FROM, stagger: ARC_SWEEP, arc: [1.75, 1.5 - Math.PI], colors: [P.sumi] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "arc", count: 6, life: 320, size: 0.04, stretch: 6, speed: 1.3, drag: ARC_DRAG, radius: 0.84, delay: ARC_FROM + 10, stagger: ARC_SWEEP - 10, arc: [1.75, 1.5 - Math.PI], colors: [P.ember, P.goldLight], glow: 1.4 },
      { blend: "ink", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 620, size: 0.5, grow: 5, delay: IMPACT, colors: [P.sumi] },
      { blend: "ink", shape: "puff", at: "hit-ground", motion: "radial", count: 14, life: [720, 1000], size: 0.22, grow: 2.4, speed: 2.2, drag: 3, rise: 0.1, delay: IMPACT, colors: [P.washiShade, P.stone] },
    ],
  },
  "trail-thrust": {
    family: "trail",
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 14, life: 400, size: 0.1, stretch: 6, speed: 1, delay: ARC_FROM, stagger: ARC_SWEEP - 40, colors: [P.sumi, P.sumiSoft] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 5, life: 260, size: 0.035, stretch: 8, speed: 1.2, delay: ARC_FROM + 20, stagger: ARC_SWEEP - 50, colors: [P.washi, P.goldLight], glow: 1.5 },
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 240, size: 0.34, grow: 1.6, delay: IMPACT - 5, colors: [P.white], glow: 2.2 },
    ],
  },
  "projectile-arrow": {
    family: "projectile",
    travelMs: IMPACT - RELEASE,
    loft: SHOT_LOFT,
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "from-hand", motion: "travel", count: 1, life: IMPACT - RELEASE, size: 0.14, stretch: 8, delay: RELEASE, colors: [P.sumi] },
      // The flight is quick, so the shot is read by what it leaves: a brushed speed line laid hand to
      // target as the arrow passes, with a gold edge, lingering half a second after it lands.
      { blend: "ink", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 12, life: [520, 640], size: 0.075, stretch: 6, speed: 0.4, delay: RELEASE, stagger: IMPACT - RELEASE, colors: [P.sumi, P.sumiSoft] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 6, life: 320, size: 0.04, stretch: 8, speed: 0.4, delay: RELEASE, stagger: IMPACT - RELEASE, colors: [P.white, P.goldLight], glow: 1.8 },
      { blend: "ink", shape: "puff", at: "from-hand", motion: "line", count: 8, life: 460, size: 0.11, grow: 0.8, delay: RELEASE, stagger: IMPACT - RELEASE, colors: [P.ash, P.sumiSoft] },
    ],
  },
  "projectile-bolt": {
    family: "projectile",
    travelMs: BOLT_LANDS - BOLT_RELEASE,
    loft: SHOT_LOFT,
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "from-hand", motion: "travel", count: 1, life: BOLT_LANDS - BOLT_RELEASE, size: 0.14, stretch: 5, colors: [P.sumi] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 10, life: 380, size: 0.05, stretch: 6, speed: 0.6, stagger: BOLT_LANDS - BOLT_RELEASE, colors: [P.ember, P.goldLight], glow: 1.9 },
      { blend: "ink", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 8, life: 520, size: 0.065, stretch: 5, speed: 0.4, stagger: BOLT_LANDS - BOLT_RELEASE, colors: [P.sumiSoft] },
    ],
  },
  "projectile-kunai": {
    family: "projectile",
    travelMs: IMPACT - RELEASE,
    loft: SHOT_LOFT,
    emitters: [
      // 30 rad/s: about one turn a frame-pair, so the blade is seen tumbling, not a blur.
      { blend: "ink", shape: "shard", at: "from-hand", motion: "travel", count: 1, life: IMPACT - RELEASE, size: 0.18, spin: 30, delay: RELEASE, colors: [P.sumiSoft] },
      { blend: "ink", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 10, life: 480, size: 0.07, stretch: 5, speed: 0.6, delay: RELEASE, stagger: IMPACT - RELEASE, colors: [P.sumi] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 5, life: 300, size: 0.035, stretch: 7, speed: 0.5, delay: RELEASE, stagger: IMPACT - RELEASE, colors: [P.moonPale], glow: 1.6 },
    ],
  },

  // ---- what a blow met ----------------------------------------------------------------------------------
  glance: {
    family: "impact",
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "spray", count: 6, life: 380, size: 0.07, stretch: 4, speed: 2.2, spread: 0.9, gravity: 3, colors: [P.sumiSoft] },
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 180, size: 0.2, colors: [P.white], glow: 1.6 },
    ],
  },
  // A plain hit reads by weight: the flash disc lands first (one frame of white), the big blot opens
  // behind it with a ring of wet ink, and the ink leaves along the blow, as flicked brush strokes and
  // as drops that fall, with a few gold sparks knocked off. Lives run about twice the old cut, so the
  // splash is still open while the number pops.
  hit: {
    family: "impact",
    shake: 0.22,
    emitters: [
      { blend: "glow", shape: "puff", at: "hit", motion: "still", count: 1, life: FLASH_MS, size: 0.62, grow: 1.35, colors: [P.white], glow: 1.6 },
      { blend: "ink", shape: "blot", at: "hit", motion: "still", count: 1, life: 520, size: 0.44, grow: 2, colors: [P.sumi] },
      { blend: "ink", shape: "ring", at: "hit", motion: "still", count: 1, life: 380, size: 0.3, grow: 3.2, delay: 20, colors: [P.sumiSoft] },
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "spray", count: 8, life: [300, 420], size: 0.08, stretch: 5, speed: 4.4, spread: 0.45, gravity: 4, drag: 0.8, colors: [P.sumi, P.sumiSoft] },
      { blend: "ink", shape: "blot", at: "hit", motion: "spray", count: 16, life: [560, 800], size: 0.095, grow: 0.6, speed: 3, spread: 0.75, gravity: 6, colors: [P.sumi, P.sumi, P.sumiSoft] },
      { blend: "glow", shape: "star", at: "hit", motion: "burst", count: 5, life: [220, 340], size: 0.07, speed: 2.6, drag: 3, gravity: 2, colors: [P.goldLight, P.ember, P.white], glow: 1.9 },
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 150, size: 0.32, colors: [P.white], glow: 1.8 },
    ],
  },
  crit: {
    family: "impact",
    shake: 0.7,
    wash: 0.85,
    emitters: [
      { blend: "glow", shape: "puff", at: "hit", motion: "still", count: 1, life: FLASH_MS + 20, size: 0.28, grow: 1.4, colors: [P.goldLight], glow: 1.1 },
      { blend: "ink", shape: "blot", at: "hit", motion: "still", count: 1, life: 620, size: 0.5, grow: 2.3, colors: [P.sumi] },
      // Gold-tipped brush flicks along the blow, ahead of the heavier drops.
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "spray", count: 12, life: [320, 460], size: 0.065, stretch: 6, speed: 5.6, spread: 0.5, gravity: 4, drag: 1.5, colors: [P.gold, P.goldLight], glow: 2.2 },
      { blend: "ink", shape: "blot", at: "hit", motion: "spray", count: 26, life: [600, 900], size: 0.11, grow: 0.6, speed: 4, spread: 1.0, gravity: 5.5, colors: [P.gold, P.goldLight, P.sumi] },
      // The ring and stars are seen from the crit's close-up, a couple of meters off: at grow 7 the ring
      // (×1.45 at intensity 3) swept past the frame as a white arc.
      { blend: "glow", shape: "ring", at: "hit", motion: "still", count: 1, life: 560, size: 0.3, grow: 3.5, colors: [P.goldLight], glow: 1.4 },
      { blend: "glow", shape: "star", at: "hit", motion: "burst", count: 8, life: 440, size: 0.16, speed: 2.2, drag: 4, colors: [P.goldLight, P.white], glow: 1.8 },
      // The second pop: gold-ink sparks thrown a beat after the first, falling slowly in an arc, so the
      // crit keeps fizzing through the hit-stop and the number.
      { blend: "glow", shape: "star", at: "hit", motion: "burst", count: 8, life: [420, 620], size: 0.06, speed: 3, drag: 2.5, gravity: 2.5, delay: 120, colors: [P.goldLight, P.ember, P.gold], glow: 2.2 },
      // Deck dust from the skid: born on the mark, carried back along the blow about half a meter
      // (speed over drag), as far as the feet slide.
      { blend: "ink", shape: "puff", at: "hit-ground", motion: "spray", count: 10, life: [600, 850], size: 0.14, grow: 2.2, speed: 2, spread: 0.7, drag: 4, gravity: 1, delay: CRIT_SKID_MS, stagger: CRIT_SKID_LEN_MS, colors: [P.washiShade, P.stone] },
    ],
  },
  "block-full": {
    family: "guard",
    shake: 0.12,
    emitters: [
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 300, size: 0.6, grow: 1.6, colors: [P.white], glow: 2.6 },
      { blend: "glow", shape: "ring", at: "hit", motion: "still", count: 2, life: 640, size: 0.3, grow: 5, stagger: 180, colors: [P.goldLight], glow: 1.6 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 12, life: [340, 480], size: 0.055, stretch: 5, speed: 3, drag: 3, gravity: 3, colors: [P.goldLight, P.ember], glow: 2 },
      // The guard's flare: a few hot sparks hanging off the struck face after the glint.
      { blend: "glow", shape: "star", at: "hit", motion: "burst", count: 6, life: [320, 480], size: 0.07, speed: 1.8, drag: 3, gravity: 1.5, delay: 60, colors: [P.goldLight, P.ember], glow: 2 },
    ],
  },
  "block-partial": {
    family: "guard",
    emitters: [
      { blend: "ink", shape: "shard", at: "hit", motion: "burst", count: 8, life: [520, 720], size: 0.11, speed: 1.8, gravity: 6, spin: 9, colors: [P.woodDark, P.sumiSoft] },
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "spray", count: 6, life: 300, size: 0.055, stretch: 4, speed: 2.4, spread: 0.6, colors: [P.sumi] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 5, life: [220, 320], size: 0.035, stretch: 5, speed: 2.8, drag: 3, gravity: 3, colors: [P.ember, P.goldLight], glow: 1.8 },
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 170, size: 0.34, colors: [P.white], glow: 1.6 },
    ],
  },
  mirrored: {
    family: "guard",
    emitters: [
      { blend: "ink", shape: "disc", at: "hit", motion: "still", count: 1, life: 700, size: 0.56, grow: 1.15, colors: [P.bronze] },
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 2, life: 360, size: 0.34, grow: 1.4, stagger: 200, colors: [P.goldLight], glow: 2.6 },
      { blend: "glow", shape: "ring", at: "hit", motion: "still", count: 1, life: 560, size: 0.4, grow: 3.5, delay: 80, colors: [P.bronze, P.goldLight], glow: 1.5 },
    ],
  },
  smothered: {
    family: "status",
    emitters: [
      { blend: "ink", shape: "puff", at: "hit", motion: "rise", count: 16, life: [800, 1000], size: 0.32, grow: 2.6, speed: 0.45, radius: 0.5, rise: 0.6, drag: 1, colors: [P.ash, P.washiShade, P.stone] },
    ],
  },
  hexed: {
    family: "status",
    emitters: [
      { blend: "glow", shape: "sigil", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 700, size: 1.1, grow: 1.15, spin: 1.2, colors: [P.hex], glow: 1.5 },
      { blend: "ink", shape: "puff", at: "hit", motion: "rise", count: 8, life: 700, size: 0.18, grow: 1.8, speed: 0.4, radius: 0.35, colors: [P.plum, P.hex] },
    ],
  },

  // ---- perk layers --------------------------------------------------------------------------------------
  venom: {
    family: "status",
    emitters: [
      { blend: "ink", shape: "blot", at: "hit", motion: "fall", count: 10, life: [650, 900], size: 0.07, speed: 0.3, radius: 0.25, rise: 0.2, gravity: 4, colors: [P.venom, P.moss] },
      { blend: "glow", shape: "ring", at: "hit", motion: "rise", count: 6, life: 820, size: 0.07, grow: 1.6, speed: 0.55, radius: 0.25, colors: [P.venom], glow: 1.4 },
    ],
  },
  chill: {
    family: "status",
    emitters: [
      { blend: "glow", shape: "shard", at: "hit", motion: "burst", count: 12, life: [520, 720], size: 0.1, speed: 1.8, drag: 2.5, spin: 4, colors: [P.ice, P.frost], glow: 1.5 },
      { blend: "ink", shape: "puff", at: "hit-ground", motion: "rise", count: 8, life: 1000, size: 0.3, grow: 2, speed: 0.3, radius: 0.5, colors: [P.frost] },
    ],
  },
  // A drain: life pulled out of the one hit (`hit`, the cue's `to`) as a ribbon arching back into the
  // drinker (`from`). Crimson strokes lead and gold motes trail them, so the stream turns from blood-red
  // to gold as it crosses; a sting flares where it leaves and a heal bloom opens where it lands.
  lifesteal: {
    family: "status",
    loft: DRAIN_LOFT,
    emitters: [
      { blend: "glow", shape: "ring", at: "hit", motion: "still", count: 1, life: 320, size: 0.22, grow: 2.2, colors: [P.crimson], glow: 1.6 },
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "back", count: 14, life: DRAIN_FLIGHT, size: 0.085, stretch: 4, spread: 0.14, stagger: 420, colors: [P.crimson, P.lacquer, P.vermilionDeep] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "back", count: 10, life: DRAIN_FLIGHT, size: 0.045, stretch: 6, spread: 0.1, delay: 40, stagger: 420, colors: [P.crimson, P.vermilion], glow: 2 },
      { blend: "glow", shape: "star", at: "hit", motion: "back", count: 8, life: DRAIN_FLIGHT, size: 0.06, spread: 0.2, spin: 4, delay: 180, stagger: 420, colors: [P.goldLight, P.gold, P.ember], glow: 2 },
      // The bloom opens as the head of the ribbon lands (its first drops fly DRAIN_FLIGHT[0]).
      { blend: "glow", shape: "puff", at: "from", motion: "still", count: 1, life: 480, size: 0.42, grow: 1.5, delay: DRAIN_FLIGHT[0], colors: [P.crimson], glow: 1.5 },
      { blend: "glow", shape: "ring", at: "from", motion: "still", count: 1, life: 520, size: 0.3, grow: 3, delay: DRAIN_FLIGHT[0] + 40, colors: [P.goldLight], glow: 1.3 },
      { blend: "glow", shape: "puff", at: "from", motion: "rise", count: 6, life: [600, 820], size: 0.05, speed: 0.8, radius: 0.3, rise: 0.3, delay: DRAIN_FLIGHT[0], stagger: 300, colors: [P.goldLight, P.crimson], glow: 1.7 },
    ],
  },
  pierce: {
    family: "impact",
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "spray", count: 8, life: 340, size: 0.065, stretch: 8, speed: 5, spread: 0.12, colors: [P.sumi] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "spray", count: 3, life: 260, size: 0.04, stretch: 10, speed: 6, spread: 0.06, colors: [P.white], glow: 2 },
    ],
  },
  "keen-glint": {
    family: "status",
    emitters: [
      { blend: "glow", shape: "star", at: "from-hand", motion: "still", count: 1, life: 380, size: 0.28, grow: 2, spin: 2, colors: [P.white], glow: 3 },
      { blend: "glow", shape: "star", at: "from-hand", motion: "burst", count: 3, life: 320, size: 0.08, speed: 0.8, colors: [P.goldLight], glow: 2 },
    ],
  },
  rally: {
    family: "status",
    emitters: [
      { blend: "glow", shape: "star", at: "from", motion: "still", count: 1, life: 360, size: 0.5, grow: 1.6, colors: [P.vermilion], glow: 2.2 },
      { blend: "glow", shape: "puff", at: "from-ground", motion: "rise", count: 10, life: 900, size: 0.085, speed: 1.1, radius: 0.45, colors: [P.vermilion, P.ember], glow: 1.6 },
    ],
  },
  regen: {
    family: "mend",
    emitters: [
      { blend: "ink", shape: "leaf", at: "from-ground", motion: "rise", count: 12, life: [900, 1200], size: 0.09, speed: 0.7, radius: 0.5, rise: 0.4, spin: 3, colors: [P.moss, P.pine, P.venom] },
    ],
  },
  ward: {
    family: "guard",
    emitters: [
      { blend: "ink", shape: "square", at: "from", motion: "orbit", count: 6, life: 900, size: 0.12, speed: 3.2, radius: 0.65, rise: 0.5, colors: [P.washi] },
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 800, size: 1.3, grow: 1.05, colors: [P.vermilion], glow: 1.3 },
    ],
  },
  cleanse: {
    family: "mend",
    emitters: [
      { blend: "ink", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 3, life: 600, size: 0.2, grow: 8, stagger: 160, colors: [P.prussianLight, P.ice] },
      { blend: "ink", shape: "blot", at: "from-ground", motion: "rise", count: 8, life: 500, size: 0.05, speed: 1.6, radius: 0.3, gravity: 4, colors: [P.ice] },
    ],
  },
  "gilded-trail": {
    family: "gilded",
    emitters: [
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 12, life: 400, size: 0.05, stretch: 6, speed: 0.8, delay: ARC_FROM + 10, stagger: ARC_SWEEP - 10, colors: [P.gold, P.goldLight], glow: 2 },
    ],
  },

  // ---- others ---------------------------------------------------------------------------------------------
  heal: {
    family: "mend",
    emitters: [
      { blend: "glow", shape: "puff", at: "from-ground", motion: "rise", count: 16, life: [800, 1100], size: 0.07, speed: 0.9, radius: 0.45, rise: 0.6, colors: [P.goldLight, P.ochre, P.washi], glow: 1.6 },
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 600, size: 0.3, grow: 4, colors: [P.goldLight], glow: 1.2 },
    ],
  },
  "poison-tick": {
    family: "status",
    emitters: [
      { blend: "glow", shape: "ring", at: "from", motion: "rise", count: 8, life: 650, size: 0.07, grow: 1.5, speed: 0.6, radius: 0.3, colors: [P.venom], glow: 1.3 },
      { blend: "ink", shape: "blot", at: "from", motion: "fall", count: 5, life: 500, size: 0.06, radius: 0.2, rise: 0.1, gravity: 4, colors: [P.moss] },
    ],
  },
  blast: {
    family: "burst",
    shake: 0.4,
    emitters: [
      { blend: "glow", shape: "puff", at: "hit", motion: "still", count: 1, life: 200, size: 0.8, grow: 1.6, colors: [P.ember], glow: 2.6 },
      { blend: "glow", shape: "star", at: "hit", motion: "burst", count: 24, life: [450, 650], size: 0.1, speed: 4, gravity: 3, drag: 1.2, colors: [P.ember, P.goldLight, P.vermilion], glow: 2.6 },
      { blend: "ink", shape: "puff", at: "hit", motion: "rise", count: 10, life: 900, size: 0.3, grow: 2.2, speed: 0.5, radius: 0.4, delay: 80, colors: [P.ash, P.sumiSoft] },
    ],
  },
  saved: {
    family: "burst",
    emitters: [
      { blend: "glow", shape: "shard", at: "from", motion: "burst", count: 18, life: [500, 700], size: 0.1, speed: 2.6, gravity: 2, spin: 6, colors: [P.gold, P.goldLight], glow: 2.2 },
      { blend: "glow", shape: "ring", at: "from", motion: "still", count: 1, life: 450, size: 0.4, grow: 4, colors: [P.goldLight], glow: 2 },
    ],
  },
  // The body meets the deck: the pool spreads under it, a ring of wet ink runs out ahead of the pool,
  // and drops jump up off the boards and fall back.
  "ko-ink": {
    family: "burst",
    shake: 0.38,
    emitters: [
      { blend: "ink", shape: "blot", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 1800, size: 0.5, grow: 4.4, colors: [P.sumi] },
      { blend: "ink", shape: "blot", orient: "ground", at: "from-ground", motion: "radial", count: 10, life: 1800, size: 0.2, grow: 1.3, speed: 2.2, drag: 4, colors: [P.sumi, P.sumiSoft] },
      { blend: "ink", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 700, size: 0.5, grow: 6, colors: [P.sumiSoft] },
      { blend: "ink", shape: "blot", at: "from-ground", motion: "rise", count: 10, life: [380, 560], size: 0.06, speed: 2.6, spread: 1, radius: 0.35, gravity: 9, colors: [P.sumi, P.sumiSoft] },
    ],
  },
  "overtime-lantern": {
    family: "mend",
    emitters: [
      { blend: "glow", shape: "puff", at: "from-ground", motion: "rise", count: 18, life: [1500, 2000], size: 0.09, speed: 0.5, radius: 1.2, rise: 0.8, colors: [P.ember, P.goldLight], glow: 1.8 },
    ],
  },

  // ---- the cinematic pass (crit cut scene, finishing blow, victory) ---------------------------------
  // The crit's coil: ink mist and gold strokes drawn in from a shell around the attacker, a ring on
  // the deck tightening onto their feet, and the weapon hand catching light. Everything is gathered
  // by WINDUP_AURA_MS, when the swing starts.
  "windup-aura": {
    family: "cine",
    shake: 0.1,
    emitters: [
      { blend: "ink", shape: "puff", at: "from", motion: "gather", count: 8, life: [620, 700], size: 0.26, grow: 0.4, radius: 1.3, stagger: 50, colors: [P.sumiSoft, P.ash] },
      { blend: "ink", shape: "streak", orient: "velocity", at: "from", motion: "gather", count: 18, life: [420, 520], size: 0.065, stretch: 5, radius: 1.1, stagger: 220, colors: [P.sumi, P.sumiSoft] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from", motion: "gather", count: 10, life: [400, 480], size: 0.045, stretch: 6, radius: 0.9, delay: 50, stagger: 220, colors: [P.gold, P.goldLight], glow: 2.2 },
      { blend: "ink", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: WINDUP_AURA_MS, size: 1.8, grow: 0.3, colors: [P.sumi] },
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: WINDUP_AURA_MS - 120, size: 1.5, grow: 0.25, delay: 120, colors: [P.goldLight], glow: 1.6 },
      { blend: "glow", shape: "star", at: "from-hand", motion: "still", count: 1, life: WINDUP_AURA_MS, size: 0.12, grow: 2.6, spin: 3, colors: [P.goldLight], glow: 2.4 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "burst", count: 8, life: [140, 200], size: 0.025, stretch: 5, speed: 1.8, drag: 6, stagger: WINDUP_AURA_MS - 210, colors: [P.goldLight, P.white], glow: 2.6 },
    ],
  },
  // The landing's hot metal: white-gold streaks thrown all round and a tighter cone along the blow,
  // stretched by their speed and dead inside a quarter second, over a white core.
  "impact-sparks": {
    family: "cine",
    // The core stays small and short: a crit's close-up holds it at its peak through the hit-stop, and
    // at 0.5 it whited out the one hit on a phone.
    emitters: [
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 90, size: 0.2, grow: 1.4, colors: [P.white], glow: 1.6 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 22, life: [140, 260], size: 0.035, stretch: 9, speed: 6.5, drag: 6, gravity: 4, colors: [P.goldLight, P.white, P.ember], glow: 2.8 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "spray", count: 14, life: [120, 220], size: 0.03, stretch: 10, speed: 8, spread: 0.7, drag: 4, gravity: 3, colors: [P.white, P.goldLight], glow: 3 },
    ],
  },
  // A heavy landing's shove through the deck: an ink ring and a gold one racing out over the boards,
  // dust and flecks of ink kicked outward under them.
  shockwave: {
    family: "cine",
    shake: 0.35,
    emitters: [
      { blend: "ink", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 480, size: 0.4, grow: 9, colors: [P.sumi] },
      { blend: "glow", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 400, size: 0.3, grow: 8, delay: 20, colors: [P.goldLight], glow: 1.5 },
      { blend: "ink", shape: "puff", at: "hit-ground", motion: "radial", count: 16, life: [650, 950], size: 0.17, grow: 2.6, speed: 3.8, drag: 4, rise: 0.06, colors: [P.washiShade, P.stone, P.ash] },
      { blend: "ink", shape: "blot", orient: "ground", at: "hit-ground", motion: "radial", count: 10, life: [900, 1200], size: 0.085, speed: 3, drag: 5, colors: [P.sumi, P.sumiSoft] },
    ],
  },
  // The finishing blow, the biggest thing in the game: a white flash, a great blot, a pillar of ink
  // standing up through the fallen with a gold core, ink thrown along the blow and every way, gold
  // shards and a second burst of gold sparks, rings in the air and on the deck, then embers left
  // drifting up through the slow fall. Lives are long because the knockout plays in slow motion
  // (TIMELINE_MS.finisher, then the fall): the splash should still be open while the body drops.
  finisher: {
    family: "cine",
    shake: 0.9,
    wash: 1,
    emitters: [
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 200, size: 0.35, grow: 1.5, colors: [P.white], glow: 1.6 },
      // Sized for the finisher's close-up, where the one falling has to stay readable behind it.
      { blend: "ink", shape: "blot", at: "hit", motion: "still", count: 1, life: 900, size: 0.32, grow: 2, colors: [P.sumi] },
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "still", count: 1, life: 1000, size: 0.28, grow: 1.2, stretch: 7, colors: [P.sumi] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "still", count: 1, life: 600, size: 0.1, grow: 1.1, stretch: 16, delay: 40, colors: [P.goldLight], glow: 2.2 },
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit-ground", motion: "rise", count: 12, life: [600, 850], size: 0.085, stretch: 7, speed: 6.5, drag: 3, radius: 0.3, colors: [P.sumi, P.sumiSoft] },
      { blend: "ink", shape: "blot", at: "hit", motion: "spray", count: 30, life: [700, 1100], size: 0.115, grow: 0.6, speed: 5, spread: 1.1, gravity: 6, colors: [P.sumi, P.sumi, P.sumiSoft] },
      { blend: "ink", shape: "blot", at: "hit", motion: "burst", count: 14, life: [650, 950], size: 0.075, speed: 3.6, gravity: 7, colors: [P.sumi, P.sumiSoft] },
      { blend: "glow", shape: "shard", at: "hit", motion: "burst", count: 16, life: [700, 1100], size: 0.12, speed: 4.2, drag: 1.5, gravity: 3.5, spin: 8, colors: [P.gold, P.goldLight], glow: 2.4 },
      // The second burst: gold and ember sparks thrown a beat after the blow, as the slow motion takes
      // hold, so the knockout keeps glittering while the fallen one drops.
      { blend: "glow", shape: "star", at: "hit", motion: "burst", count: 12, life: [600, 900], size: 0.065, speed: 3.2, drag: 2, gravity: 2, delay: 180, colors: [P.goldLight, P.ember, P.white], glow: 2.4 },
      // Rings in the air stay inside the close-up (at grow 9 they framed the whole picture in gold).
      { blend: "glow", shape: "ring", at: "hit", motion: "still", count: 2, life: 720, size: 0.35, grow: 3, stagger: 180, colors: [P.goldLight], glow: 1.1 },
      { blend: "ink", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 850, size: 0.6, grow: 8, colors: [P.sumi] },
      { blend: "glow", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 700, size: 0.4, grow: 6, delay: 60, colors: [P.goldLight], glow: 1.2 },
      { blend: "glow", shape: "puff", at: "hit", motion: "rise", count: 14, life: [1400, 2000], size: 0.055, speed: 0.45, drag: 0.3, radius: 0.8, delay: 200, stagger: 900, colors: [P.ember, P.goldLight], glow: 1.8 },
    ],
  },
  // The winner's petals: sakura drifting down around them, each swaying on its own small circle and
  // turning as it falls, with gold motes rising through them. Gone by VICTORY_PETALS_MS.
  "victory-petals": {
    family: "cine",
    emitters: [
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 900, size: 0.6, grow: 4, colors: [P.goldLight], glow: 1.2 },
      { blend: "ink", shape: "leaf", at: "from-ground", motion: "flutter", count: 26, life: [1500, 1900], size: 0.09, speed: 0.55, radius: 1.3, rise: 2.2, spin: 2.4, stagger: VICTORY_PETALS_MS - 1900, colors: [P.sakura, P.sakura, P.sakuraDeep, P.washi] },
      { blend: "ink", shape: "leaf", at: "from-ground", motion: "flutter", count: 14, life: [1400, 1800], size: 0.06, speed: 0.45, radius: 1.7, rise: 2.6, spin: 3, delay: 150, stagger: VICTORY_PETALS_MS - 1950, colors: [P.sakuraDeep, P.sakura, P.white] },
      { blend: "glow", shape: "star", at: "from-ground", motion: "rise", count: 12, life: [1100, 1600], size: 0.05, speed: 0.6, radius: 0.6, rise: 0.4, stagger: VICTORY_PETALS_MS - 1600, colors: [P.goldLight, P.gold], glow: 2 },
    ],
  },
};

// ---- lasting statuses ------------------------------------------------------------------------------------
// A body aura re-spawned every STATUS_PULSE_MS while the status holds (from = the fighter carrying it).
// Light on purpose (under about 20 particles a pulse), births spread over STATUS_SPREAD so the aura
// streams instead of popping, and every pulse dies by STATUS_PULSE_END_MS: past the next pulse, so
// the loop never shows a gap, and short of the one after, so no more than two pulses ever stack.
// Each has a steady piece born with the pulse (a ring, a sigil, plates, a flare) that outlives
// STATUS_PULSE_MS by itself, so the seam holds whatever the random births do.
const STATUS: Readonly<Record<FighterStatus, FxSpec>> = {
  // Green bubbles rising off the body, venom dripping from it, a faint sickly haze.
  poison: {
    family: "status",
    loop: true,
    emitters: [
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 1600, size: 0.7, grow: 1.15, colors: [P.venom], glow: 1.1 },
      { blend: "glow", shape: "ring", at: "from", motion: "rise", count: 8, life: [700, 950], size: 0.05, grow: 1.4, speed: 0.5, radius: 0.3, rise: 0.3, stagger: STATUS_SPREAD - 100, colors: [P.venom, P.moss], glow: 1.4 },
      { blend: "ink", shape: "blot", at: "from", motion: "fall", count: 5, life: [500, 700], size: 0.04, speed: 0.3, radius: 0.25, rise: 0.1, gravity: 5, stagger: STATUS_SPREAD, colors: [P.venom, P.moss] },
      { blend: "ink", shape: "puff", at: "from", motion: "rise", count: 4, life: [1000, 1300], size: 0.2, grow: 1.6, speed: 0.15, radius: 0.35, stagger: STATUS_SPREAD - 400, colors: [P.venom, P.moss] },
    ],
  },
  // A violet sigil turning slowly at the feet, sparks circling it, dark wisps rising off the body.
  hex: {
    family: "status",
    loop: true,
    emitters: [
      { blend: "glow", shape: "sigil", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 1650, size: 1.0, grow: 1.05, spin: 0.9, colors: [P.hex], glow: 1.3 },
      { blend: "glow", shape: "star", at: "from-ground", motion: "orbit", count: 6, life: [900, 1200], size: 0.05, speed: 1.6, radius: 0.55, stagger: STATUS_SPREAD - 400, colors: [P.hex, P.plum], glow: 1.8 },
      { blend: "ink", shape: "puff", at: "from", motion: "rise", count: 5, life: [800, 1100], size: 0.14, grow: 1.8, speed: 0.35, radius: 0.35, stagger: STATUS_SPREAD - 200, colors: [P.plum, P.sumiSoft] },
    ],
  },
  // Iron plates circling the chest like armor held up by the vow, a cold glint riding them.
  oath: {
    family: "status",
    loop: true,
    emitters: [
      { blend: "ink", shape: "square", at: "from", motion: "orbit", count: 5, life: 1650, size: 0.14, speed: 1.5, radius: 0.55, rise: 0.4, stagger: 200, colors: [P.sumiSoft, P.ash, P.moonSilver] },
      { blend: "glow", shape: "star", at: "from", motion: "orbit", count: 4, life: [500, 700], size: 0.06, speed: 1.5, radius: 0.55, rise: 0.4, stagger: STATUS_SPREAD, colors: [P.moonPale, P.white], glow: 2 },
    ],
  },
  // A red-orange war aura flickering up from the feet, sparks streaming off it, a ring of heat.
  "battle-cry": {
    family: "status",
    loop: true,
    emitters: [
      { blend: "glow", shape: "puff", at: "from-ground", motion: "rise", count: 10, life: [500, 750], size: 0.12, grow: 0.4, speed: 1.2, radius: 0.35, rise: 0.2, stagger: STATUS_SPREAD + 100, colors: [P.vermilion, P.ember, P.crimson], glow: 1.6 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-ground", motion: "rise", count: 6, life: [400, 600], size: 0.035, stretch: 5, speed: 2, radius: 0.4, stagger: STATUS_SPREAD + 100, colors: [P.ember, P.goldLight], glow: 2 },
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 1600, size: 1.1, grow: 1.1, colors: [P.ember], glow: 1.2 },
    ],
  },
  // Vermilion banner sparks streaming off the weapon hand.
  rally: {
    family: "status",
    loop: true,
    emitters: [
      { blend: "glow", shape: "star", at: "from-hand", motion: "burst", count: 6, life: [380, 560], size: 0.05, speed: 1.2, drag: 2, stagger: STATUS_SPREAD + 100, colors: [P.vermilion, P.goldLight], glow: 2 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "rise", count: 5, life: [420, 600], size: 0.03, stretch: 4, speed: 1.4, radius: 0.12, stagger: STATUS_SPREAD, colors: [P.vermilion, P.ember], glow: 1.8 },
      // Two flares on the hand, the second lit before the first fades, so the hand never goes dark.
      { blend: "glow", shape: "star", at: "from-hand", motion: "still", count: 1, life: 800, size: 0.12, grow: 1.4, spin: 2, colors: [P.vermilion], glow: 1.6 },
      { blend: "glow", shape: "star", at: "from-hand", motion: "still", count: 1, life: 820, size: 0.1, grow: 1.5, spin: -2.4, delay: 700, colors: [P.ember], glow: 1.6 },
    ],
  },
  // Green leaves and soft motes drifting up around the fighter.
  regen: {
    family: "status",
    loop: true,
    emitters: [
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 1600, size: 0.9, grow: 1.1, colors: [P.jade], glow: 1.1 },
      { blend: "ink", shape: "leaf", at: "from-ground", motion: "rise", count: 7, life: [1000, 1300], size: 0.07, speed: 0.45, radius: 0.45, rise: 0.3, spin: 2.5, stagger: STATUS_SPREAD - 400, colors: [P.moss, P.pine, P.venom, P.jade] },
      { blend: "glow", shape: "puff", at: "from-ground", motion: "rise", count: 6, life: [700, 1000], size: 0.04, speed: 0.5, radius: 0.4, rise: 0.5, stagger: STATUS_SPREAD - 100, colors: [P.venom, P.jade], glow: 1.6 },
    ],
  },
};
/**
 * A status this build does not know (a newer server): a few faint pale motes, never a hit. The pulse
 * repeats every STATUS_PULSE_MS, and a hit splash there would read as damage the fighter never took.
 */
const STATUS_FALLBACK: FxSpec = {
  family: "status",
  loop: true,
  emitters: [
    { blend: "glow", shape: "puff", at: "from", motion: "rise", count: 4, life: [1500, 1700], size: 0.04, speed: 0.25, radius: 0.35, stagger: 300, colors: [P.washi], glow: 1.1 },
  ],
};

// ---- abilities -------------------------------------------------------------------------------------------
// Each ability is a short scene in two cues (client/three/abilityScenes.ts stages them): the cast, on
// the caster (no `to`), then the aimed cue at its release (`to` set) carrying the flight and, after
// ABILITY_FLIGHT, the landing on whom it is for. Every one has its own shape, motion and color: the
// Firecracker a lit paper cracker lobbed into a burst of red paper and sparks, the Poison Vial a
// dripping bottle shattering into a green cloud, the Hex Doll a violet thread and a sigil slammed
// down, the Frost Fan a blizzard gust, the War Horn rings of sound, Iron Vow plates slammed onto the
// body, Smoke a billowing cloud, Mirror a turning kaleidoscope, Focus ink rings of time, Second Wind a
// whirlwind, Whetstone sparks off the edge, Loaded Dice weighted dice, the Lucky Charm shattering into
// light. The landing's camera shake comes from the base cue the director lands with it (blast,
// shockwave), fired at the landing itself; a spec's own shake would fire at the cast.
const SPECIAL: Readonly<Record<SpecialId, FxSpec>> = {
  gamble: {
    family: "ability",
    emitters: [
      // Three dice tumble out of the hand, with flecks of ink knocked off them.
      { blend: "ink", shape: "die", at: "from-hand", motion: "burst", count: 3, life: 800, size: 0.22, speed: 2.2, gravity: 6, spin: 9, colors: [P.white] },
      { blend: "ink", shape: "blot", at: "from-hand", motion: "burst", count: 8, life: [260, 420], size: 0.05, speed: 2.8, gravity: 5, colors: [P.sumi, P.sumiSoft] },
      { blend: "glow", shape: "star", at: "from-hand", motion: "burst", count: 6, life: 400, size: 0.1, speed: 1.4, colors: [P.goldLight], glow: 2 },
    ],
  },
  // Three strokes of the stone down the edge, each throwing hot sparks and grit off the hand, then
  // the honed edge catching the light in one white glint.
  whetstone: {
    family: "ability",
    emitters: [
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "spray", count: 20, life: [220, 380], size: 0.03, stretch: 7, speed: 4, spread: 0.6, gravity: 8, stagger: 800, colors: [P.ember, P.goldLight, P.white], glow: 2.6 },
      { blend: "ink", shape: "blot", at: "from-hand", motion: "spray", count: 5, life: [300, 450], size: 0.025, speed: 1.5, spread: 0.7, gravity: 6, stagger: 800, colors: [P.sumiSoft] },
      { aimed: true, blend: "glow", shape: "star", at: "from-hand", motion: "still", count: 1, life: 420, size: 0.4, grow: 1.8, spin: 3, colors: [P.white], glow: 3 },
      { aimed: true, blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "burst", count: 6, life: 300, size: 0.04, stretch: 10, speed: 2, drag: 4, colors: [P.white, P.goldLight], glow: 2.4 },
      { aimed: true, blend: "glow", shape: "ring", at: "hit", motion: "still", count: 1, life: 500, size: 0.3, grow: 3, colors: [P.gold], glow: 1.5 },
    ],
  },
  // Breath drawn in from all round, then a whirlwind spinning up the body with leaves in it, and a
  // ring of wind thrown out over the deck as the stamp lands, gold motes rising (the cards readied).
  "second-wind": {
    family: "ability",
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "from", motion: "gather", count: 10, life: [600, 800], size: 0.05, stretch: 5, radius: 1.3, stagger: 300, colors: [P.washi, P.frost] },
      { aimed: true, blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "orbit", count: 12, life: 900, size: 0.07, stretch: 6, speed: 6.5, radius: 0.65, rise: 1.4, stagger: 300, colors: [P.washi, P.frost, P.white] },
      { aimed: true, blend: "ink", shape: "leaf", at: "hit", motion: "orbit", count: 8, life: 1000, size: 0.07, speed: 5, radius: 0.8, rise: 1.2, spin: 6, stagger: 250, colors: [P.jade, P.moss, P.washi] },
      { aimed: true, blend: "glow", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 600, size: 0.4, grow: 6, delay: ABILITY_FLIGHT["second-wind"], colors: [P.frost], glow: 1.3 },
      { aimed: true, blend: "ink", shape: "streak", orient: "velocity", at: "hit-ground", motion: "radial", count: 10, life: [400, 550], size: 0.05, stretch: 6, speed: 4, drag: 2, delay: ABILITY_FLIGHT["second-wind"], colors: [P.washi, P.frost] },
      { aimed: true, blend: "glow", shape: "puff", at: "hit-ground", motion: "rise", count: 10, life: [800, 1100], size: 0.05, speed: 1.2, radius: 0.5, rise: 0.3, delay: ABILITY_FLIGHT["second-wind"], stagger: 300, colors: [P.goldLight, P.jade], glow: 1.8 },
    ],
  },
  // Ink motes drawn slowly to the head and a ring closing on it (the mind narrowing), then the eyes
  // snap open: a white flash, rings of time thrown out from the head, gold clock-lines, a dial on the deck.
  focus: {
    family: "ability",
    emitters: [
      { blend: "ink", shape: "blot", at: "from-head", motion: "gather", count: 8, life: [700, 900], size: 0.04, radius: 0.9, stagger: 400, colors: [P.sumi, P.sumiSoft] },
      { blend: "ink", shape: "ring", at: "from-head", motion: "still", count: 1, life: 1100, size: 0.9, grow: 0.3, colors: [P.sumiSoft] },
      { aimed: true, blend: "glow", shape: "star", at: "hit-head", motion: "still", count: 1, life: 220, size: 0.3, grow: 1.6, colors: [P.white], glow: 2.6 },
      { aimed: true, blend: "ink", shape: "ring", at: "hit-head", motion: "still", count: 3, life: 800, size: 0.25, grow: 9, stagger: 260, colors: [P.sumi] },
      { aimed: true, blend: "glow", shape: "ring", at: "hit-head", motion: "still", count: 1, life: 600, size: 0.2, grow: 7, delay: 120, colors: [P.goldLight], glow: 1.5 },
      { aimed: true, blend: "glow", shape: "streak", orient: "velocity", at: "hit-head", motion: "burst", count: 12, life: [260, 380], size: 0.025, stretch: 8, speed: 3.5, drag: 3, colors: [P.goldLight, P.white], glow: 2.4 },
      { aimed: true, blend: "ink", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 1000, size: 0.4, grow: 4, colors: [P.sumiSoft] },
    ],
  },
  // A lit fuse spitting in the hand, then the bomb dropped at the feet: a pale pop and a cloud
  // billowing up and rushing out over the deck until the fighter is gone inside it.
  smoke: {
    family: "ability",
    emitters: [
      { blend: "glow", shape: "star", at: "from-hand", motion: "still", count: 1, life: 450, size: 0.07, grow: 1.5, colors: [P.ember], glow: 2.2 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "burst", count: 5, life: [120, 200], size: 0.02, stretch: 4, speed: 1.4, drag: 4, stagger: 400, colors: [P.ember, P.goldLight], glow: 2.4 },
      { aimed: true, blend: "glow", shape: "puff", at: "hit-ground", motion: "still", count: 1, life: 220, size: 0.9, grow: 1.8, delay: ABILITY_FLIGHT.smoke, colors: [P.washi], glow: 1.6 },
      { aimed: true, blend: "ink", shape: "puff", at: "hit-ground", motion: "rise", count: 16, life: [1600, 2100], size: 0.55, grow: 2.6, speed: 0.55, radius: 1, rise: 0.9, drag: 0.7, delay: ABILITY_FLIGHT.smoke, stagger: 300, colors: [P.ash, P.stone, P.washiShade, P.sumiSoft] },
      { aimed: true, blend: "ink", shape: "puff", at: "hit-ground", motion: "radial", count: 10, life: [900, 1200], size: 0.36, grow: 2.4, speed: 3, drag: 3, delay: ABILITY_FLIGHT.smoke, colors: [P.washiShade, P.ash] },
      { aimed: true, blend: "ink", shape: "puff", at: "hit", motion: "rise", count: 6, life: [1500, 1900], size: 0.5, grow: 1.8, speed: 0.25, radius: 0.4, delay: ABILITY_FLIGHT.smoke + 150, colors: [P.sumiSoft, P.ash] },
    ],
  },
  // The Lucky Charm (a passive: the director plays it on the save). Light drawn into the charm, cracks
  // of light out of it, then it shatters: gold shards, a white flash and a column of light up the body.
  "iron-will": {
    family: "ability",
    emitters: [
      { blend: "glow", shape: "star", at: "from", motion: "gather", count: 10, life: [380, 450], size: 0.05, radius: 1, stagger: 80, colors: [P.goldLight, P.white], glow: 2.2 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "burst", count: 4, life: [100, 160], size: 0.02, stretch: 5, speed: 1, stagger: 380, colors: [P.goldLight], glow: 2.6 },
      { aimed: true, blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 200, size: 0.7, grow: 1.5, colors: [P.white], glow: 2.4 },
      { aimed: true, blend: "glow", shape: "shard", at: "hit", motion: "burst", count: 14, life: [600, 900], size: 0.07, speed: 3.2, gravity: 3, spin: 9, colors: [P.goldLight, P.gold, P.white], glow: 2.4 },
      { aimed: true, blend: "glow", shape: "streak", orient: "velocity", at: "hit-ground", motion: "rise", count: 10, life: [600, 800], size: 0.05, stretch: 9, speed: 3.4, radius: 0.35, colors: [P.goldLight, P.white], glow: 2.2 },
    ],
  },
  // Breath drawn in as red sparks, heat tightening at the feet, then the horn: rings of sound thrown
  // out over the deck and from the horn's mouth, sound-lines racing to the foe, red sparks streaming
  // up off the player, and dust kicked off the foe as the blast reaches them.
  "battle-cry": {
    family: "ability",
    emitters: [
      { blend: "glow", shape: "streak", orient: "velocity", at: "from", motion: "gather", count: 10, life: [500, 650], size: 0.035, stretch: 5, radius: 1.2, stagger: 250, colors: [P.vermilion, P.ember], glow: 1.8 },
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 800, size: 1.6, grow: 0.35, colors: [P.crimson], glow: 1.3 },
      { aimed: true, blend: "ink", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 3, life: 700, size: 0.4, grow: 11, stagger: 240, colors: [P.vermilion] },
      { aimed: true, blend: "glow", shape: "ring", at: "from-hand", motion: "still", count: 2, life: 500, size: 0.2, grow: 7, stagger: 200, colors: [P.ember], glow: 1.5 },
      { aimed: true, blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 10, life: [300, 420], size: 0.04, stretch: 9, speed: 3, stagger: ABILITY_FLIGHT["battle-cry"], colors: [P.vermilion, P.goldLight], glow: 2 },
      { aimed: true, blend: "glow", shape: "puff", at: "from-ground", motion: "rise", count: 10, life: [700, 900], size: 0.1, grow: 1.4, speed: 1.4, radius: 0.5, rise: 0.4, colors: [P.vermilion, P.crimson, P.ember], glow: 1.7 },
      { aimed: true, blend: "ink", shape: "puff", at: "hit-ground", motion: "radial", count: 8, life: [600, 800], size: 0.16, grow: 2.2, speed: 2.2, drag: 3, delay: ABILITY_FLIGHT["battle-cry"], colors: [P.washiShade, P.stone] },
      { aimed: true, blend: "glow", shape: "star", at: "hit", motion: "spray", count: 6, life: 300, size: 0.05, speed: 2, spread: 0.6, delay: ABILITY_FLIGHT["battle-cry"], colors: [P.ember], glow: 2 },
    ],
  },
  // Iron plates rising slowly round the body as the vow is made, then slammed onto it: a white flash,
  // sparks off the metal, an iron ring stamped on the deck and a cold sheen.
  oath: {
    family: "ability",
    emitters: [
      { blend: "ink", shape: "square", at: "from", motion: "orbit", count: 6, life: 1200, size: 0.15, speed: 1.2, radius: 0.9, rise: 0.9, colors: [P.sumiSoft, P.ash, P.moonSilver] },
      { blend: "glow", shape: "star", at: "from", motion: "orbit", count: 4, life: [500, 800], size: 0.05, speed: 1.2, radius: 0.92, rise: 0.9, stagger: 600, colors: [P.moonPale, P.white], glow: 2 },
      { aimed: true, blend: "ink", shape: "square", at: "hit", motion: "gather", count: 8, life: ABILITY_FLIGHT.oath, size: 0.18, grow: 0.7, radius: 0.9, colors: [P.moonSilver, P.ash, P.sumiSoft] },
      { aimed: true, blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 140, size: 0.5, grow: 1.4, delay: ABILITY_FLIGHT.oath, colors: [P.white], glow: 2 },
      { aimed: true, blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 12, life: [160, 260], size: 0.03, stretch: 7, speed: 4.5, drag: 5, gravity: 4, delay: ABILITY_FLIGHT.oath, colors: [P.white, P.moonPale, P.goldLight], glow: 2.6 },
      { aimed: true, blend: "ink", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 700, size: 0.5, grow: 4, delay: ABILITY_FLIGHT.oath, colors: [P.sumi] },
      { aimed: true, blend: "glow", shape: "ring", at: "hit", motion: "still", count: 1, life: 420, size: 0.4, grow: 3, delay: ABILITY_FLIGHT.oath + 40, colors: [P.moonSilver], glow: 1.4 },
    ],
  },
  // Venom dripping and bubbling from the vial in the hand, then the vial lobbed (a glass glint round a
  // green core, dripping as it flies) to shatter on the foe: glass, a green splash, a ring on the
  // deck and a sickly cloud that hangs over them.
  poison: {
    family: "ability",
    travelMs: ABILITY_FLIGHT.poison,
    loft: POISON_LOFT,
    emitters: [
      { blend: "ink", shape: "blot", at: "from-hand", motion: "fall", count: 6, life: [380, 520], size: 0.035, speed: 0.2, radius: 0.05, rise: 0.02, gravity: 6, stagger: 500, colors: [P.venom, P.moss] },
      { blend: "glow", shape: "ring", at: "from-hand", motion: "rise", count: 6, life: [450, 650], size: 0.03, grow: 1.6, speed: 0.5, radius: 0.06, stagger: 550, colors: [P.venom], glow: 1.5 },
      { blend: "glow", shape: "puff", at: "from-hand", motion: "still", count: 1, life: 700, size: 0.14, grow: 1.3, colors: [P.venom], glow: 1.4 },
      { aimed: true, blend: "glow", shape: "shard", at: "from-hand", motion: "travel", count: 1, life: ABILITY_FLIGHT.poison, size: 0.11, spin: 8, colors: [P.frost], glow: 1.4 },
      { aimed: true, blend: "glow", shape: "puff", at: "from-hand", motion: "travel", count: 1, life: ABILITY_FLIGHT.poison, size: 0.07, colors: [P.venom], glow: 2 },
      { aimed: true, blend: "ink", shape: "blot", at: "from-hand", motion: "line", count: 8, life: [400, 600], size: 0.04, gravity: 5, stagger: ABILITY_FLIGHT.poison, colors: [P.venom, P.moss] },
      { aimed: true, blend: "glow", shape: "shard", at: "hit", motion: "burst", count: 10, life: [420, 600], size: 0.06, speed: 3, gravity: 7, spin: 12, delay: ABILITY_FLIGHT.poison, colors: [P.frost, P.white, P.ice], glow: 1.8 },
      { aimed: true, blend: "ink", shape: "blot", at: "hit", motion: "spray", count: 10, life: [500, 700], size: 0.07, speed: 2.6, spread: 0.9, gravity: 6, delay: ABILITY_FLIGHT.poison, colors: [P.venom, P.moss] },
      { aimed: true, blend: "ink", shape: "puff", at: "hit", motion: "rise", count: 7, life: [1200, 1600], size: 0.28, grow: 2.6, speed: 0.3, radius: 0.4, drag: 0.5, delay: ABILITY_FLIGHT.poison + 40, colors: [P.venom, P.moss] },
      { aimed: true, blend: "glow", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 700, size: 0.3, grow: 5, delay: ABILITY_FLIGHT.poison, colors: [P.venom], glow: 1.3 },
    ],
  },
  // Gold drawn into the palm round two weighted dice spinning there; when the better face is kept, a
  // gold ring on the deck, gold rising off it and ink knocked out round it.
  "loaded-die": {
    family: "ability",
    emitters: [
      { blend: "ink", shape: "die", at: "from-hand", motion: "orbit", count: 2, life: 700, size: 0.12, speed: 1.2, radius: 0.18, rise: 0.1, spin: 6, colors: [P.white, P.washi] },
      { blend: "glow", shape: "star", at: "from-hand", motion: "gather", count: 8, life: [450, 600], size: 0.05, radius: 0.7, stagger: 200, colors: [P.goldLight, P.gold], glow: 2.2 },
      { aimed: true, blend: "glow", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 700, size: 0.4, grow: 5, colors: [P.gold], glow: 1.4 },
      { aimed: true, blend: "glow", shape: "streak", orient: "velocity", at: "hit-ground", motion: "rise", count: 8, life: [500, 700], size: 0.03, stretch: 6, speed: 2.2, radius: 0.7, colors: [P.goldLight], glow: 2 },
      { aimed: true, blend: "ink", shape: "blot", at: "hit-ground", motion: "radial", count: 6, life: 600, size: 0.04, speed: 1.8, drag: 4, colors: [P.sumi] },
    ],
  },
  // Light caught in the charm, then a kaleidoscope round the body: bronze plates and gold glints
  // turning one way, pale shards the other, and a flash of mirror light as it closes.
  mirror: {
    family: "ability",
    emitters: [
      { blend: "glow", shape: "star", at: "from-hand", motion: "gather", count: 8, life: [400, 550], size: 0.05, radius: 0.9, stagger: 300, colors: [P.goldLight, P.white], glow: 2.2 },
      { blend: "glow", shape: "star", at: "from-hand", motion: "still", count: 1, life: 600, size: 0.18, grow: 1.8, spin: 3, colors: [P.bronze], glow: 2 },
      { aimed: true, blend: "ink", shape: "disc", at: "hit", motion: "orbit", count: 8, life: 1300, size: 0.2, speed: 3.2, radius: 0.75, rise: 0.9, colors: [P.bronze, P.moonSilver] },
      { aimed: true, blend: "glow", shape: "star", at: "hit", motion: "orbit", count: 8, life: 1300, size: 0.06, speed: 3.2, radius: 0.77, rise: 0.9, colors: [P.goldLight], glow: 2.2 },
      { aimed: true, blend: "glow", shape: "shard", at: "hit", motion: "orbit", count: 6, life: 1100, size: 0.08, speed: -2.4, radius: 0.45, rise: 0.6, colors: [P.moonPale, P.white], glow: 1.8 },
      { aimed: true, blend: "glow", shape: "ring", at: "hit", motion: "still", count: 1, life: 520, size: 0.5, grow: 3.4, delay: ABILITY_FLIGHT.mirror, colors: [P.goldLight], glow: 1.8 },
      { aimed: true, blend: "glow", shape: "star", at: "hit", motion: "burst", count: 8, life: [300, 450], size: 0.07, speed: 2, drag: 3, delay: ABILITY_FLIGHT.mirror, colors: [P.white, P.goldLight], glow: 2.6 },
    ],
  },
  // A paper cracker with its fuse lit, spitting sparks and smoke in the hand; lobbed high, trailing
  // sparks and smoke; then it bursts on the foe: a white flash, a fire bloom, its red paper blown
  // every way, gold sparks, a smoke puff and a scorch on the deck (the director lands "blast" with it).
  firecracker: {
    family: "ability",
    travelMs: ABILITY_FLIGHT.firecracker,
    loft: FIRECRACKER_LOFT,
    emitters: [
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "burst", count: 8, life: [120, 220], size: 0.025, stretch: 4, speed: 1.8, drag: 4, gravity: 3, stagger: 850, colors: [P.ember, P.goldLight, P.white], glow: 2.6 },
      { blend: "glow", shape: "star", at: "from-hand", motion: "still", count: 1, life: 900, size: 0.09, grow: 1.8, spin: 6, colors: [P.ember], glow: 2.4 },
      { blend: "ink", shape: "puff", at: "from-hand", motion: "rise", count: 4, life: [600, 800], size: 0.06, grow: 2.4, speed: 0.35, radius: 0.04, stagger: 700, colors: [P.ash, P.washiShade] },
      { aimed: true, blend: "ink", shape: "square", at: "from-hand", motion: "travel", count: 1, life: ABILITY_FLIGHT.firecracker, size: 0.12, spin: 10, colors: [P.lacquer] },
      { aimed: true, blend: "glow", shape: "star", at: "from-hand", motion: "travel", count: 1, life: ABILITY_FLIGHT.firecracker, size: 0.1, spin: 8, colors: [P.ember], glow: 2.6 },
      { aimed: true, blend: "glow", shape: "star", at: "from-hand", motion: "line", count: 10, life: [200, 320], size: 0.03, speed: 0.4, stagger: ABILITY_FLIGHT.firecracker, colors: [P.ember, P.goldLight], glow: 2.4 },
      { aimed: true, blend: "ink", shape: "puff", at: "from-hand", motion: "line", count: 6, life: [500, 700], size: 0.07, grow: 2.2, stagger: ABILITY_FLIGHT.firecracker, colors: [P.ash, P.washiShade] },
      { aimed: true, blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 110, size: 0.55, grow: 1.6, delay: ABILITY_FLIGHT.firecracker, colors: [P.white], glow: 2.2 },
      { aimed: true, blend: "glow", shape: "puff", at: "hit", motion: "still", count: 1, life: 260, size: 0.5, grow: 2.2, delay: ABILITY_FLIGHT.firecracker, colors: [P.ember], glow: 2.4 },
      { aimed: true, blend: "ink", shape: "square", at: "hit", motion: "burst", count: 14, life: [900, 1300], size: 0.06, speed: 3.2, gravity: 3.5, drag: 1.4, spin: 9, delay: ABILITY_FLIGHT.firecracker, colors: [P.lacquer, P.vermilion, P.crimson, P.goldLight] },
      { aimed: true, blend: "glow", shape: "star", at: "hit-head", motion: "burst", count: 12, life: [450, 700], size: 0.07, speed: 4.2, gravity: 2.5, drag: 1.2, delay: ABILITY_FLIGHT.firecracker, colors: [P.goldLight, P.ember, P.white], glow: 2.8 },
      { aimed: true, blend: "ink", shape: "puff", at: "hit", motion: "rise", count: 6, life: [1100, 1500], size: 0.3, grow: 2.4, speed: 0.45, radius: 0.35, drag: 0.6, delay: ABILITY_FLIGHT.firecracker + 60, colors: [P.ash, P.sumiSoft, P.stone] },
      { aimed: true, blend: "ink", shape: "blot", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 1400, size: 0.5, grow: 1.8, delay: ABILITY_FLIGHT.firecracker, colors: [P.sumiSoft] },
    ],
  },
  // A passive (more health from the start): never played as a scene, kept for an older server.
  ox: {
    family: "ability",
    emitters: [
      { blend: "glow", shape: "puff", at: "from", motion: "rise", count: 16, life: 900, size: 0.3, grow: 1.8, speed: 0.4, radius: 0.5, rise: 0.8, colors: [P.ochre, P.woodPale], glow: 1.3 },
      { blend: "ink", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 700, size: 0.5, grow: 3.4, colors: [P.woodDark] },
    ],
  },
  // Cold drawn into the fan and frost mist at the feet, then the fan snaps: a blizzard gust (streaks,
  // ice shards and snow) racing across to the foe, a frost bloom on them and hoarfrost on the deck.
  frost: {
    family: "ability",
    emitters: [
      { blend: "glow", shape: "puff", at: "from-hand", motion: "gather", count: 8, life: [450, 600], size: 0.06, radius: 0.8, stagger: 200, colors: [P.ice, P.frost], glow: 1.6 },
      { blend: "ink", shape: "puff", at: "from-ground", motion: "rise", count: 4, life: [700, 900], size: 0.2, grow: 1.8, speed: 0.25, radius: 0.4, colors: [P.frost, P.washi] },
      { aimed: true, blend: "ink", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 12, life: [380, 520], size: 0.06, stretch: 7, speed: 2.4, spread: 0.35, stagger: ABILITY_FLIGHT.frost, colors: [P.frost, P.washi, P.white] },
      { aimed: true, blend: "glow", shape: "shard", at: "from-hand", motion: "spray", count: 14, life: [420, 560], size: 0.06, speed: 6, spread: 0.22, spin: 7, drag: 0.4, colors: [P.ice, P.frost, P.white], glow: 1.5 },
      { aimed: true, blend: "glow", shape: "puff", at: "from-hand", motion: "line", count: 8, life: [600, 800], size: 0.03, speed: 0.3, spread: 0.5, stagger: ABILITY_FLIGHT.frost, colors: [P.white, P.ice], glow: 1.4 },
      { aimed: true, blend: "glow", shape: "ring", at: "hit", motion: "still", count: 1, life: 500, size: 0.3, grow: 4, delay: ABILITY_FLIGHT.frost, colors: [P.ice], glow: 1.6 },
      { aimed: true, blend: "ink", shape: "blot", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 1400, size: 0.6, grow: 1.7, delay: ABILITY_FLIGHT.frost, colors: [P.frost] },
    ],
  },
  // Violet ink and sparks drawn into the doll over a sigil at the caster's feet, then a curse-thread
  // flicked across to the foe and a great sigil slammed down under them, chains of light rising
  // through them and dark wisps.
  hex: {
    family: "ability",
    emitters: [
      { blend: "ink", shape: "puff", at: "from-hand", motion: "gather", count: 8, life: [500, 640], size: 0.12, grow: 0.5, radius: 0.9, stagger: 250, colors: [P.plum, P.sumiSoft] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "gather", count: 8, life: [420, 520], size: 0.03, stretch: 5, radius: 0.8, stagger: 300, colors: [P.hex], glow: 2 },
      { blend: "glow", shape: "sigil", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 1000, size: 0.7, grow: 1.3, spin: 1.8, colors: [P.plum], glow: 1.2 },
      { aimed: true, blend: "glow", shape: "streak", orient: "velocity", at: "from-hand", motion: "line", count: 12, life: [300, 420], size: 0.04, stretch: 6, speed: 0.6, stagger: ABILITY_FLIGHT.hex, colors: [P.hex, P.plum], glow: 2.2 },
      { aimed: true, blend: "ink", shape: "blot", at: "from-hand", motion: "line", count: 8, life: [500, 700], size: 0.05, stagger: ABILITY_FLIGHT.hex, colors: [P.sumi, P.plum] },
      { aimed: true, blend: "glow", shape: "sigil", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 1100, size: 2.2, grow: 0.55, spin: -2.4, delay: ABILITY_FLIGHT.hex, colors: [P.hex], glow: 1.8 },
      { aimed: true, blend: "ink", shape: "sigil", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 1200, size: 1.25, grow: 1.05, spin: 1.2, delay: ABILITY_FLIGHT.hex + 80, colors: [P.plum] },
      { aimed: true, blend: "glow", shape: "streak", orient: "velocity", at: "hit-ground", motion: "rise", count: 10, life: [500, 750], size: 0.035, stretch: 8, speed: 2.6, radius: 0.5, delay: ABILITY_FLIGHT.hex, colors: [P.hex, P.plum], glow: 2 },
      { aimed: true, blend: "ink", shape: "puff", at: "hit", motion: "rise", count: 6, life: [800, 1100], size: 0.2, grow: 2, speed: 0.4, radius: 0.35, delay: ABILITY_FLIGHT.hex, colors: [P.plum, P.sumiSoft] },
    ],
  },
};

const GILDED: Readonly<Record<GildedPerk, FxSpec>> = {
  thorns: {
    family: "gilded",
    emitters: [{ blend: "glow", shape: "shard", at: "hit", motion: "burst", count: 12, life: 400, size: 0.12, speed: 3, drag: 3, colors: [P.gold, P.goldLight], glow: 2 }],
  },
  flow: {
    family: "gilded",
    emitters: [{ blend: "glow", shape: "streak", orient: "velocity", at: "from", motion: "orbit", count: 14, life: 900, size: 0.05, stretch: 6, speed: 5, radius: 0.6, rise: 0.7, colors: [P.gold, P.goldLight], glow: 1.8 }],
  },
  echo: {
    family: "gilded",
    emitters: [{ blend: "glow", shape: "ring", at: "hit", motion: "still", count: 2, life: 450, size: 0.3, grow: 6, stagger: 180, colors: [P.goldLight], glow: 2 }],
  },
  sunder: {
    family: "gilded",
    shake: 0.25,
    emitters: [
      { blend: "glow", shape: "shard", at: "hit", motion: "spray", count: 14, life: 500, size: 0.11, speed: 3.4, spread: 0.8, gravity: 5, spin: 7, colors: [P.gold], glow: 2 },
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 6, life: 260, size: 0.05, stretch: 6, speed: 2.2, colors: [P.sumi] },
    ],
  },
  // The second cut: a small, quick gold stroke laid across the first (trail-slash's arc mirrored, so
  // the two read as an X), a gold flick where it ends, and a few flecks knocked off. Its number lands
  // when the stroke is whole (TWIN_CUT_MS).
  twin: {
    family: "gilded",
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "arc", count: 18, life: [380, 520], size: 0.1, stretch: 2.8, speed: 1.4, drag: ARC_DRAG, radius: 0.56, stagger: TWIN_CUT_MS, arc: [Math.PI - 2.3, Math.PI + 0.8], colors: [P.gold, P.bronze] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "arc", count: 8, life: 320, size: 0.03, stretch: 6, speed: 1.6, drag: ARC_DRAG, radius: 0.52, delay: 10, stagger: TWIN_CUT_MS - 10, arc: [Math.PI - 2.3, Math.PI + 0.8], colors: [P.goldLight, P.washi], glow: 1.6 },
      { blend: "glow", shape: "star", at: "hit", motion: "still", count: 1, life: 200, size: 0.26, delay: TWIN_CUT_MS, colors: [P.goldLight], glow: 2 },
      { blend: "glow", shape: "shard", at: "hit", motion: "spray", count: 6, life: [300, 420], size: 0.05, speed: 2.4, spread: 0.7, gravity: 4, spin: 8, delay: TWIN_CUT_MS, colors: [P.gold, P.goldLight], glow: 1.8 },
    ],
  },
  toll: {
    family: "gilded",
    emitters: [
      { blend: "glow", shape: "ring", at: "from-head", motion: "still", count: 3, life: 500, size: 0.25, grow: 5, stagger: 160, colors: [P.gold], glow: 1.8 },
      { blend: "ink", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 600, size: 0.4, grow: 5, colors: [P.bronze] },
    ],
  },
  surge: {
    family: "gilded",
    emitters: [{ blend: "glow", shape: "streak", orient: "velocity", at: "from-ground", motion: "rise", count: 16, life: 600, size: 0.06, stretch: 7, speed: 4, radius: 0.4, colors: [P.gold, P.goldLight], glow: 2.2 }],
  },
};

/**
 * A shield card's look as a blow meets it (cardLook.ts GUARD_SIG), laid over block-full or block-partial.
 * The director cues it GUARD_LEAD ms before the blow lands, so a ward is up and a fan is already sweeping
 * when it does; whatever answers the contact waits GUARD_LEAD. Like block-full, the cue runs from the
 * attacker to the guard, so `hit` is the guard's struck face.
 */
export const GUARD_LEAD = 220;

const GUARD: Readonly<Record<GuardSig, FxSpec>> = {
  // The gauntlets: a curved energy shield thrown from the fists (owner, 2026-10-27: "like Iron Man").
  // Light gathers into the hands, the cap flares where the blow meets it, and blue sparks skate off its face.
  aegis: {
    family: "guard",
    ward: { shape: "cap", color: P.ice, rim: P.frost, pattern: "hex", radius: 1.15, lifeMs: 900 },
    emitters: [
      { blend: "glow", shape: "star", at: "hit", motion: "gather", count: 10, life: GUARD_LEAD, size: 0.05, radius: 0.5, colors: [P.ice, P.frost], glow: 2 },
      { blend: "glow", shape: "ring", at: "hit", motion: "still", count: 1, life: 420, size: 0.25, grow: 3, delay: GUARD_LEAD, colors: [P.frost], glow: 1.8 },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 14, life: [260, 380], size: 0.04, stretch: 6, speed: 3.6, drag: 4, delay: GUARD_LEAD, colors: [P.ice, P.frost, P.white], glow: 2.2 },
    ],
  },
  // The temple bell: a bronze dome rung by the blow, its sound rippling out along the deck.
  bell: {
    family: "guard",
    shake: 0.1,
    ward: { shape: "dome", color: P.bronze, rim: P.goldLight, pattern: "rings", radius: 1.0, lifeMs: 1000 },
    emitters: [
      { blend: "glow", shape: "ring", at: "hit", motion: "still", count: 3, life: 620, size: 0.3, grow: 4, delay: GUARD_LEAD, stagger: 260, colors: [P.goldLight, P.bronze], glow: 1.5 },
      { blend: "ink", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 2, life: 800, size: 0.6, grow: 4, delay: GUARD_LEAD, stagger: 300, colors: [P.bronze] },
    ],
  },
  // The turtle shell: a jade hex dome, and green chips knocked off where it is struck.
  shell: {
    family: "guard",
    ward: { shape: "dome", color: P.jade, rim: P.frost, pattern: "hex", radius: 0.95, lifeMs: 900 },
    emitters: [
      { blend: "glow", shape: "shard", at: "hit", motion: "burst", count: 10, life: [320, 460], size: 0.07, speed: 2.4, drag: 3, gravity: 3, spin: 8, delay: GUARD_LEAD, colors: [P.jade, P.frost], glow: 1.8 },
    ],
  },
  // The umbrella: the canopy spins and throws a wheel of petals round the one under it.
  parasol: {
    family: "guard",
    emitters: [
      { blend: "ink", shape: "leaf", at: "hit", motion: "orbit", count: 14, life: [700, 900], size: 0.08, speed: 5, radius: 0.6, rise: 0.5, spin: 6, colors: [P.sakura, P.sakuraDeep, P.washi] },
      { blend: "ink", shape: "leaf", at: "hit", motion: "flutter", count: 10, life: [900, 1200], size: 0.07, speed: 0.5, radius: 0.6, rise: 0.6, spin: 4, delay: GUARD_LEAD, colors: [P.sakura, P.sakuraDeep] },
    ],
  },
  // The war fan: one sweep of wind across the blow, and dust driven off the deck.
  gust: {
    family: "guard",
    emitters: [
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "arc", count: 16, life: [320, 440], size: 0.05, stretch: 7, speed: 2.4, drag: ARC_DRAG, radius: 0.7, stagger: GUARD_LEAD, arc: [-0.6, Math.PI + 0.6], colors: [P.frost, P.washi], glow: 1.4 },
      { blend: "ink", shape: "puff", at: "hit-ground", motion: "radial", count: 10, life: [600, 820], size: 0.16, grow: 2.2, speed: 2.2, drag: 3, delay: GUARD_LEAD, colors: [P.washiShade, P.stone] },
    ],
  },
  // The spiked shield: steel spikes flung back off the face, and hot sparks.
  thorns: {
    family: "guard",
    emitters: [
      { blend: "ink", shape: "shard", at: "hit", motion: "burst", count: 10, life: [360, 520], size: 0.09, speed: 3.2, drag: 3, gravity: 4, spin: 10, delay: GUARD_LEAD, colors: [P.moonSilver, P.sumiSoft] },
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 10, life: [220, 340], size: 0.035, stretch: 6, speed: 4, drag: 3, gravity: 3, delay: GUARD_LEAD, colors: [P.ember, P.goldLight], glow: 2 },
    ],
  },
  // Iron plate, helmet and cuirass: orange sparks that bounce on the deck, and a gray clang ring.
  iron: {
    family: "guard",
    emitters: [
      { blend: "glow", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 14, life: [420, 620], size: 0.035, stretch: 5, speed: 3.4, drag: 1.5, gravity: 7, delay: GUARD_LEAD, colors: [P.ember, P.goldLight, P.ochre], glow: 2.2 },
      { blend: "ink", shape: "ring", at: "hit", motion: "still", count: 1, life: 360, size: 0.3, grow: 2.6, delay: GUARD_LEAD, colors: [P.moonSilver] },
    ],
  },
  // Wood: splinters that spin and drop, and a puff of sawdust.
  timber: {
    family: "guard",
    emitters: [
      { blend: "ink", shape: "shard", at: "hit", motion: "burst", count: 12, life: [520, 760], size: 0.1, speed: 2.4, gravity: 7, spin: 12, delay: GUARD_LEAD, colors: [P.woodPale, P.wood, P.woodDark] },
      { blend: "ink", shape: "puff", at: "hit", motion: "burst", count: 6, life: [500, 700], size: 0.12, grow: 2, speed: 0.8, drag: 2, delay: GUARD_LEAD, colors: [P.woodPale, P.washiShade] },
    ],
  },
  // A rice sack or a straw hat: grains and straw knocked loose, pattering down.
  rice: {
    family: "guard",
    emitters: [
      { blend: "ink", shape: "blot", at: "hit", motion: "burst", count: 18, life: [520, 760], size: 0.035, speed: 2.2, gravity: 8, delay: GUARD_LEAD, colors: [P.washi, P.white] },
      { blend: "ink", shape: "streak", orient: "velocity", at: "hit", motion: "burst", count: 8, life: [520, 700], size: 0.03, stretch: 6, speed: 1.8, gravity: 5, spin: 6, delay: GUARD_LEAD, colors: [P.ochre, P.woodPale] },
    ],
  },
  // A tower shield planted on the deck: the slam throws a dust ring and grit outward.
  slam: {
    family: "guard",
    shake: 0.16,
    emitters: [
      { blend: "ink", shape: "ring", orient: "ground", at: "hit-ground", motion: "still", count: 1, life: 640, size: 0.5, grow: 4.5, delay: GUARD_LEAD, colors: [P.washiShade] },
      { blend: "ink", shape: "puff", at: "hit-ground", motion: "radial", count: 14, life: [600, 900], size: 0.18, grow: 2.4, speed: 2.8, drag: 3, delay: GUARD_LEAD, colors: [P.washiShade, P.stone, P.ash] },
      { blend: "ink", shape: "blot", at: "hit-ground", motion: "burst", count: 8, life: [420, 600], size: 0.04, speed: 2.4, gravity: 9, delay: GUARD_LEAD, colors: [P.stone, P.sumiSoft] },
    ],
  },
};

/** A mend card's look as it is drunk or eaten (cardLook.ts MEND_SIG), laid over the plain heal. */
const MEND: Readonly<Record<MendSig, FxSpec>> = {
  // Tea: pale steam curling off the cup, and tea leaves turning round the drinker.
  tea: {
    family: "mend",
    emitters: [
      { blend: "ink", shape: "puff", at: "from-hand", motion: "rise", count: 8, life: [900, 1200], size: 0.1, grow: 2.6, speed: 0.5, radius: 0.08, rise: 0.2, drag: 0.6, stagger: 300, colors: [P.washi, P.frost] },
      { blend: "ink", shape: "leaf", at: "from", motion: "orbit", count: 8, life: [900, 1100], size: 0.07, speed: 3, radius: 0.55, rise: 0.8, spin: 4, delay: 150, colors: [P.jade, P.moss] },
    ],
  },
  // Sake and plum wine: a drift of blossom over the head, and a soft pink bloom at the feet.
  blossom: {
    family: "mend",
    emitters: [
      { blend: "ink", shape: "leaf", at: "from-head", motion: "flutter", count: 14, life: [1000, 1300], size: 0.07, speed: 0.45, radius: 0.5, rise: 0.4, spin: 4, colors: [P.sakura, P.sakuraDeep, P.washi] },
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 1, life: 700, size: 0.4, grow: 3, delay: 200, colors: [P.sakura], glow: 1.3 },
    ],
  },
  // Food: warm motes of strength rising from the bite, and a quick glow in the chest.
  food: {
    family: "mend",
    emitters: [
      { blend: "glow", shape: "star", at: "from-hand", motion: "burst", count: 8, life: [420, 600], size: 0.06, speed: 1.2, drag: 2, delay: 150, colors: [P.goldLight, P.ochre], glow: 1.8 },
      { blend: "glow", shape: "puff", at: "from", motion: "still", count: 1, life: 520, size: 0.38, grow: 1.6, delay: 250, colors: [P.ember], glow: 1.3 },
    ],
  },
  // Salve and honey: thick amber drawn in from all round and soaking into the chest.
  amber: {
    family: "mend",
    emitters: [
      { blend: "glow", shape: "blot", at: "from", motion: "gather", count: 12, life: 520, size: 0.06, radius: 0.8, colors: [P.ochre, P.gold], glow: 1.7 },
      { blend: "glow", shape: "puff", at: "from", motion: "still", count: 1, life: 560, size: 0.42, grow: 1.5, delay: 500, colors: [P.ochre], glow: 1.4 },
    ],
  },
  // Bandages: a white strip spiraling up round the body as it binds.
  ribbon: {
    family: "mend",
    emitters: [
      { blend: "ink", shape: "streak", orient: "velocity", at: "from-ground", motion: "orbit", count: 18, life: [700, 900], size: 0.06, stretch: 4, speed: 4.5, radius: 0.42, rise: 1.4, stagger: 360, colors: [P.washi, P.white] },
    ],
  },
  // Herbs and ginseng: leaves rising in a spiral, and green light.
  leaf: {
    family: "mend",
    emitters: [
      { blend: "ink", shape: "leaf", at: "from-ground", motion: "orbit", count: 14, life: [900, 1200], size: 0.08, speed: 2.6, radius: 0.5, rise: 1.3, spin: 5, stagger: 300, colors: [P.moss, P.pine, P.jade] },
      { blend: "glow", shape: "puff", at: "from-ground", motion: "rise", count: 8, life: [700, 900], size: 0.05, speed: 0.9, radius: 0.4, colors: [P.venom, P.jade], glow: 1.6 },
    ],
  },
  // The medicine box: jade charms rising, and a jade ring at the feet.
  jade: {
    family: "mend",
    emitters: [
      { blend: "glow", shape: "square", at: "from-ground", motion: "rise", count: 8, life: [800, 1000], size: 0.07, speed: 0.9, radius: 0.45, rise: 0.4, spin: 2, colors: [P.jade, P.frost], glow: 1.7 },
      { blend: "glow", shape: "ring", orient: "ground", at: "from-ground", motion: "still", count: 2, life: 700, size: 0.4, grow: 3, stagger: 220, colors: [P.jade], glow: 1.4 },
    ],
  },
  // The onsen egg: hot-spring steam welling up round the eater.
  steam: {
    family: "mend",
    emitters: [
      { blend: "ink", shape: "puff", at: "from-ground", motion: "rise", count: 12, life: [1000, 1300], size: 0.2, grow: 2.4, speed: 0.6, radius: 0.5, rise: 0.3, drag: 0.5, stagger: 400, colors: [P.washi, P.frost, P.white] },
    ],
  },
};

/** Every shield look and every mend look, in the contract's order. */
export const GUARD_SIGS = Object.keys(GUARD) as GuardSig[];
export const MEND_SIGS = Object.keys(MEND) as MendSig[];

/** Every ability and Gilded perk the engine has, read from the engine's own tables. */
export const SPECIAL_IDS = Object.keys(ABILITY_BASE) as SpecialId[];
export const GILDED_PERKS = Object.keys(PERK_LABEL) as GildedPerk[];
/** Every lasting status with a body aura (the contract's FighterStatus, held complete by the Record). */
export const STATUS_IDS = Object.keys(STATUS) as FighterStatus[];
export const ALL_FX_IDS: readonly FxId[] = [
  ...(Object.keys(BASE) as BaseFxId[]),
  ...SPECIAL_IDS.map((s) => `special:${s}` as const),
  ...GILDED_PERKS.map((g) => `gilded:${g}` as const),
  ...STATUS_IDS.map((s) => `status:${s}` as const),
  ...GUARD_SIGS.map((g) => `guard:${g}` as const),
  ...MEND_SIGS.map((m) => `mend:${m}` as const),
];

/** A plain hit, for an id this build does not know (a newer server): never nothing. */
const FALLBACK = BASE.hit;

export function fxSpec(fx: FxId): FxSpec {
  if (fx.startsWith("special:")) return SPECIAL[fx.slice(8) as SpecialId] ?? FALLBACK;
  if (fx.startsWith("gilded:")) return GILDED[fx.slice(7) as GildedPerk] ?? FALLBACK;
  if (fx.startsWith("status:")) return STATUS[fx.slice(7) as FighterStatus] ?? STATUS_FALLBACK;
  // A shield or mend look this build lacks plays nothing extra: the plain block or heal is already cued.
  if (fx.startsWith("guard:")) return GUARD[fx.slice(6) as GuardSig] ?? GUARD.iron;
  if (fx.startsWith("mend:")) return MEND[fx.slice(5) as MendSig] ?? MEND.food;
  return BASE[fx as BaseFxId] ?? FALLBACK;
}

/** Is `fx` one this build draws on purpose (not the fallback)? */
export function knownFx(fx: string): boolean {
  if (fx.startsWith("special:")) return fx.slice(8) in SPECIAL;
  if (fx.startsWith("gilded:")) return fx.slice(7) in GILDED;
  if (fx.startsWith("status:")) return fx.slice(7) in STATUS;
  if (fx.startsWith("guard:")) return fx.slice(6) in GUARD;
  if (fx.startsWith("mend:")) return fx.slice(5) in MEND;
  return fx in BASE;
}

// ---- counts and sizes -----------------------------------------------------------------------------------

/** Particle share per quality: a mid phone draws half of what a desktop does. */
export const QUALITY_COUNT = { low: 0.5, medium: 0.75, high: 1 } as const;
/** Intensity 1-3 (a light hit, a heavy one, a crit) scales count more than size. */
export const INTENSITY_COUNT = [1, 1.6, 2.3] as const;
export const INTENSITY_SIZE = [1, 1.2, 1.45] as const;
/** Reduced motion: fewer, shorter-lived particles (CLIENT.md: shorter VFX). */
export const REDUCED_COUNT = 0.7;
export const REDUCED_LIFE = 0.65;

export function emitterCount(e: Emitter, intensity: 1 | 2 | 3, quality: keyof typeof QUALITY_COUNT, reduced: boolean): number {
  // One-off pieces (a ring, a blot, a projectile head) stay single whatever the scale.
  if (e.count <= 3 && e.motion !== "burst" && e.motion !== "spray") return e.count;
  const n = e.count * QUALITY_COUNT[quality] * INTENSITY_COUNT[intensity - 1] * (reduced ? REDUCED_COUNT : 1);
  return Math.max(1, Math.round(n));
}

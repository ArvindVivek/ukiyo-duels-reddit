// The stage camera (PLAN 7.3): one frame per CameraShot, blended with exponential damping, plus a
// trauma shake. Pure maths on tuples, so every shot is tested in node; runtime.ts copies the result
// onto the three.js camera.
import type { CameraShot, Side, StageView, StageWindow } from "./contracts";

export type Vec3 = [number, number, number];

/** Where a fighter stands: feet on the deck, facing a unit horizontal direction. */
export interface Spot {
  pos: Vec3;
  facing: Vec3;
}

export interface ShotContext {
  near: Spot;
  far: Spot;
  /**
   * The fighter the shot is about: the one hit (crit-push, crit-impact), knocked out (ko-orbit,
   * finisher), casting or winding up (special, crit-windup), or the winner (victory).
   */
  focus: Spot;
  /** Stage seconds since the shot began (ko-orbit turns with it). */
  t: number;
  /** The shot's length in stage seconds (the intro lands on the wide shot at its end), Infinity when open. */
  len: number;
  /** The player's view: the close shots keep to its side of the fighters. */
  view: StageView;
  /** The canvas's width over height: the close shots hold a phone's vertical framing on any screen. */
  aspect: number;
  /** Where the dice shot leans: the middle of the live dice's landing spots (dice.ts diceAim). */
  dice: Vec3;
  /** The wide shot fitted to this canvas and its clear band (fitWide). */
  wide: CameraFrame;
}

export interface CameraFrame {
  pos: Vec3;
  look: Vec3;
  /** Multiplies the aspect-fitted field of view (a push-in narrows it). */
  fov: number;
  /** The camera's roll about its view (radians): the cut scenes' Dutch angle, 0 for the rest. */
  roll: number;
}

export const newFrame = (): CameraFrame => ({ pos: [0, 0, 0], look: [0, 0, 0], fov: 1, roll: 0 });

/**
 * Where the fighters stand: either side of the bridge's crown, four meters apart down the lane and
 * staggered across it, the near one left and the far one right, each turned to face the other. From
 * behind the near fighter the far one then stands clear of the near one's hat; in line, the hat hid
 * the far fighter's body. Feet at 0 here: the runtime lifts them onto the deck.
 */
export const MARK_X: Record<Side, number> = { near: -0.55, far: 0.6 };
export const MARK_Z: Record<Side, number> = { near: 2, far: -2 };
const facingOf = (side: Side): Vec3 => {
  const other = side === "near" ? "far" : "near";
  const dx = MARK_X[other] - MARK_X[side];
  const dz = MARK_Z[other] - MARK_Z[side];
  const len = Math.hypot(dx, dz);
  return [dx / len, 0, dz / len];
};
export const FACING: Record<Side, Readonly<Vec3>> = { near: facingOf("near"), far: facingOf("far") };

/**
 * The wide two-shot's view for a canvas of `aspect`, from what it looks at back toward the camera:
 * behind the near fighter, to its right and above, so the far fighter shows past its right shoulder.
 * A laptop gets the phone's view, swung only a little further round (SIDE_WIDE) so the two stand
 * apart across its spare width. A laptop's clear band is short, so the fit is set by height: the
 * old swing to the side (0.65, rise 0.58) looked down on a long stretch of deck between two small
 * figures, and the owner saw "too much bridge" and a fight turned sideways. From behind, the near
 * fighter stands tall in the band and the far one faces the player.
 */
const SIDE_TALL = 0.1;
const SIDE_WIDE = 0.2;
/**
 * The view's rise: low, over the near fighter's shoulder, so the fighters fill the band rather than
 * the deck under them. From behind, the camera stays near the lane and the railings (x 2) pass by
 * either side; the fit test pins that any view outside them still clears the top rail.
 */
const RISE_TALL = 0.24;
const RISE_WIDE = 0.24;
/**
 * The side view (StageView "side"), the Reckoning's print layout in 3D: from off the lane on the +x
 * side, so the near fighter stands on the left facing right and the far one on the right facing left.
 * SIDE_YAW turns it a little toward the near end, which keeps some depth and the near fighter a touch
 * larger. SIDE_RISE keeps it nearly level, a fighting game's camera at the fighters' height (about 5.6
 * degrees down): the owner found 40 degrees an aerial view. Level, the near railing would cross their
 * legs, so in this view the scenery on that side is cut away (toon.ts foregroundCut).
 */
const SIDE_YAW = 0.2;
const SIDE_RISE = 0.1;
function wideDir(aspect: number, view: StageView): Vec3 {
  if (view === "side") {
    const len = Math.hypot(1, SIDE_RISE, SIDE_YAW);
    return [1 / len, SIDE_RISE / len, SIDE_YAW / len];
  }
  const k = Math.max(0, Math.min(1, (aspect - 0.5) / 1.1));
  const d: Vec3 = [SIDE_TALL + (SIDE_WIDE - SIDE_TALL) * k, RISE_TALL + (RISE_WIDE - RISE_TALL) * k, 1];
  const len = Math.hypot(...d);
  return [d[0] / len, d[1] / len, d[2] / len];
}
/** A fighter's box for the fit: from its feet to over the tallest Wanderer's raised weapon, and its half width. */
const FIGURE_TOP = 2.05;
const FIGURE_HALF = 0.45;
/**
 * Room kept between the fighters' boxes and the edges of the clear band, as a share of it. Small:
 * the boxes are already loose (corner to corner of a 0.9 m square, up to a raised weapon), and the
 * owner asked for the fighters zoomed in as far as they go. 0.05 left a visible gap on a laptop.
 */
const FIT_MARGIN = 0.02;
/**
 * The smallest band the fit trusts, as a share of the stage's height; a squeezed HUD falls back to
 * more. A 1280x720 laptop with a tip showing leaves 0.27, and 0.4 here pushed the figures under it.
 */
const MIN_BAND = 0.24;
/**
 * On a wide canvas the fit stops asking for two whole figures, as a third-person game's shoulder shot
 * does: from behind, the near fighter's box starts at mid-thigh (NEAR_CROP meters over its feet; the
 * hand tray covers the rest) and the far fighter stays whole; side-on, both lose their feet
 * (SIDE_CROP). It eases in from CROP_FROM to CROP_FULL, so a resize never jumps, and a portrait phone,
 * whose tall band already fits two whole figures large, keeps them. Whole on a short laptop band, the
 * figures stood small in it ("the main 2 characters and fight is not prioritized").
 */
const CROP_FROM = 1.2;
const CROP_FULL = 1.5;
const NEAR_CROP = 0.9;
const SIDE_CROP = 0.15;
/** The wide shot never comes closer than this to its aim, so a tall band cannot push it into the near fighter. */
const MIN_DIST = 6.5;
/**
 * The wide shot's lens, as a share of the aspect-fitted field of view: a longer lens from further
 * back flattens the perspective, so the far fighter is not dwarfed by the near one and both fill
 * more of a laptop's short band. 1 made the near fighter about 2.5 times the far one's height.
 */
export const WIDE_LENS = 0.7;
/** A fighter's chest, above its feet. */
const CHEST = 1.15;
/** The knockout orbit: radius, height, and turn rate in radians per stage second. */
const KO_RADIUS = 3.2;
const KO_HEIGHT = 1.6;
const KO_TURN = 0.35;
/**
 * The hero shot, out in front of the caster and to their right. The fighters' marks are 4 apart,
 * so 2.6 out leaves the camera about 1.9 from the other fighter, clear of a wide straw hat (3.4
 * put it inside the brim).
 */
const SPECIAL_OUT = 2.6;
const SPECIAL_SIDE = 1.4;
/**
 * The dice shot: a gentle push in from the wide shot, never a cut away from the fight. The dice
 * land beside their throwers (dice.ts), in the wide frame already; the camera leans its aim a
 * fifth of the way toward them and, on a landscape canvas, closes in by an eighth of its distance, so
 * the roll draws the eye while both fighters stay on screen (the owner: "no zoom cut scene on the
 * die"). A portrait phone's fit already fills its width, so there it only leans: any push cut the
 * far fighter's edge. Pinned in camera.test.
 */
const DICE_LEAN = 0.2;
const DICE_PUSH = 0.125;
/** Where the dice cam looks before any die is thrown: the middle of the crown. */
export const DICE_AIM: Readonly<Vec3> = [0, 0.68, 0];

// ---- the cut scenes (crit-windup, crit-impact, finisher, victory, intro) ---------------------------

/**
 * A close cut-scene shot of one fighter, from its feet: `theta` turns the camera from straight in
 * front of them (0, along their facing) round to the line of action's +x side (PI/2, side-on), so
 * every close shot stays on the wide shot's side of the two fighters and nobody flips across the
 * screen on a cut. `eye` and `aim` are the camera's and the look's heights over the feet: an eye under
 * the aim looks up at them, the low angle that makes a fighter loom.
 */
interface Close {
  theta: number;
  eye: number;
  aim: number;
  /** The box the shot frames round its aim, in meters (width, height), whatever the screen's shape. */
  box: Box;
  /** The vertical lens in degrees the shot wants when it has room to stand back for it. */
  lens: number;
  roll: number;
}
type Box = readonly [number, number];
/**
 * From behind, the close shots come round in front of the fighter (small theta), inside the railings;
 * side-on they stay out on +x like the side view's two-shot (theta near PI/2), level enough that the
 * pitch stays within a fighting game's (the side view's cut hides the railing they look through).
 * The windup is the longest lens and tightest (chest up on a laptop); the impact cuts wider, lower
 * and rolls the other way, so the two cuts kick against each other.
 */
const CLOSE: Record<"crit-windup" | "crit-impact", Record<StageView, Close>> = {
  "crit-windup": {
    behind: { theta: 0.42, eye: 0.85, aim: 1.3, box: [1.6, 2.3], lens: 34, roll: 0.07 },
    side: { theta: 1.15, eye: 0.9, aim: 1.25, box: [1.6, 2.3], lens: 34, roll: 0.06 },
  },
  "crit-impact": {
    behind: { theta: 0.45, eye: 0.65, aim: 1.1, box: [2.1, 2.6], lens: 40, roll: -0.09 },
    side: { theta: 1.0, eye: 0.7, aim: 1.1, box: [2.1, 2.6], lens: 40, roll: -0.08 },
  },
};
/**
 * The crit's breath out after the impact: the impact's angle on the one hit, stood back to a box half
 * as big again, so the blow's aftermath reads before the cut back to wide. It stays in front of the
 * one hit; the old push along the wide camera's line ran through the near fighter's hat.
 */
const PUSH_BOX: Box = [2.6, 3.1];
const PUSH_LENS = 44;
/** How far (meters) the windup creeps in as the attacker coils, and the impact as the blow lands, over PUSH_SEC. */
const WINDUP_CREEP = 0.25;
const IMPACT_CREEP = 0.2;
const PUSH_SEC = 0.6;
/**
 * The finisher: knee height, close, circling the one who falls from in front of them toward their
 * facing (it never crosses the line of action: FINISH_MIN). Slower than the KO orbit (0.35), so it
 * reads as a held moment, not a fly-round.
 */
const FINISH_THETA: Record<StageView, number> = { behind: 0.5, side: 1.0 };
/** Wide and tall enough for the fall: a fighter going down spreads along the deck, not up. */
const FINISH_BOX: Box = [2.8, 3.1];
const FINISH_LENS = 40;
const FINISH_EYE = 0.7;
const FINISH_AIM = 0.85;
const FINISH_TURN = 0.16;
const FINISH_MIN = 0.1;
const FINISH_ROLL = 0.04;
/**
 * The victory hero shot: low in front of the winner, looking up, closing from the `from` box to the
 * `to` one over the shot (VICTORY_SEC when it has no end): whole figure and pose, then knees up.
 */
const VICTORY: Record<StageView, { theta: number; eye: number; aim: number }> = {
  behind: { theta: 0.45, eye: 0.6, aim: 1.25 },
  side: { theta: 0.95, eye: 0.75, aim: 1.2 },
};
const VICTORY_BOX = { from: [2.4, 3.0], to: [1.8, 2.5] } as const;
const VICTORY_LENS = 38;
/** How far (meters) the victory camera walks in as its box closes, so it moves, not only zooms. */
const VICTORY_PULL = 0.5;
const VICTORY_SEC = 3;
/**
 * The intro crane, over INTRO_SEC when its cue has no length: it opens high and swung round on the
 * far end's vista (the look INTRO_LOOK out past the fighters), holds a beat, then sweeps down and
 * round onto the wide shot, which it meets exactly at the end so the cut to wide cannot be seen.
 * The swing stays on the wide shot's side and at least its distance out, so it never passes near a
 * fighter; the look leads the move a little (INTRO_LEAD), as a crane operator tilts before landing.
 */
export const INTRO_SEC = 2.8;
const INTRO_HOLD = 0.25;
const INTRO_TURN = 0.5;
const INTRO_RISE = 0.55;
const INTRO_RISE_MAX = 1.1;
const INTRO_OUT = 1.3;
const INTRO_LOOK: Vec3 = [0, 1, -12];
const INTRO_LEAD = 1.2;
const INTRO_LENS = 1.25;
/**
 * Behind, the low shots stay inside the bridge's railings (x 2): outside them a knee-high camera looks
 * through the posts. The side view cuts that railing away (toon.ts foregroundCut), so it is free.
 */
const RAIL_IN = 1.75;
/** The nearest a low shot comes to its fighter after the railing pulls it in. */
const CLOSE_MIN = 1.6;
/**
 * The furthest a close shot stands back for its lens. A tall phone needs about 5 meters to fit a
 * box's width in a long lens; past this it widens the lens instead (up to BOX_WIDEST), which keeps
 * the camera clear of the other fighter and the scenery behind it.
 */
const BOX_FAR = 3.6;
/** A touch inside a tall phone's two-shot lens (fovFor(390 / 844), about 56.7): never wider than wide. */
const BOX_WIDEST = 56;
/**
 * The share of the screen's height between the cut scene's letterbox bars (hud.css .uh-cine-bar, about
 * 11 to 12 percent each): a close shot fits its box's height in that band, not the whole canvas.
 */
const CINE_BAND = 0.76;
/** How near (meters, across the deck) a close shot may stand to the fighter it is not about. */
const BOX_CLEAR = 1.1;

const set = (v: Vec3, x: number, y: number, z: number) => {
  v[0] = x;
  v[1] = y;
  v[2] = z;
};

/**
 * The horizontal direction `theta` round from `f`'s facing toward the +x side of the line of action
 * (near to far). From the near fighter's marks that side is its right and the far one's left.
 */
function around(ctx: ShotContext, f: Spot, theta: number, out: Vec3): Vec3 {
  let ux = ctx.far.pos[0] - ctx.near.pos[0];
  let uz = ctx.far.pos[2] - ctx.near.pos[2];
  const len = Math.hypot(ux, uz);
  if (len < 1e-6) {
    ux = 0;
    uz = -1;
  } else {
    ux /= len;
    uz /= len;
  }
  // The perpendicular pointing +x (near to far runs down -z, so this is (-uz, ux)).
  const px = -uz;
  const pz = ux;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  set(out, f.facing[0] * c + px * s, 0, f.facing[2] * c + pz * s);
  return out;
}

const dir: Vec3 = [0, 0, 0];
const victoryBox: [number, number] = [0, 0];

/**
 * A low shot along `d` from `f`, at `eye` over its feet, looking at `aim` over them, that frames a
 * `box` (meters) round the aim on any screen, inside the letterbox (CINE_BAND): it stands back until `lens` fits the box's height and,
 * on a tall phone, its width, then widens the lens for whatever distance the railings or BOX_FAR
 * leave it. A phone, a landscape phone and a laptop so all see the same figure. `pull` creeps it in
 * after framing, so the box tightens as it goes.
 */
function boxShot(ctx: ShotContext, f: Spot, d: Vec3, box: Box, lens: number, eye: number, aim: number, out: CameraFrame, pull = 0) {
  const half = Math.max(box[1] / (2 * CINE_BAND), box[0] / (2 * ctx.aspect));
  let r = Math.min(BOX_FAR, half / Math.tan((lens * Math.PI) / 360));
  // Behind, pull in to stay inside the railings (the side view cuts them away).
  if (ctx.view === "behind" && d[0] > 1e-6) r = Math.max(CLOSE_MIN, Math.min(r, (RAIL_IN - f.pos[0]) / d[0]));
  // Stop short of the other fighter: |w + d r| >= BOX_CLEAR, w from them to `f`, solved for r.
  const o = Math.hypot(ctx.near.pos[0] - f.pos[0], ctx.near.pos[2] - f.pos[2]) > 0.5 ? ctx.near : ctx.far;
  const wx = f.pos[0] - o.pos[0];
  const wz = f.pos[2] - o.pos[2];
  const wd = wx * d[0] + wz * d[2];
  const disc = wd * wd - (wx * wx + wz * wz) + BOX_CLEAR * BOX_CLEAR;
  if (disc > 0 && r > -wd - Math.sqrt(disc) && r < -wd + Math.sqrt(disc)) r = Math.max(1, -wd - Math.sqrt(disc));
  const v = Math.min(BOX_WIDEST, (2 * Math.atan(half / r) * 180) / Math.PI);
  r -= pull;
  set(out.pos, f.pos[0] + d[0] * r, f.pos[1] + eye, f.pos[2] + d[2] * r);
  set(out.look, f.pos[0], f.pos[1] + aim, f.pos[2]);
  out.fov = v / fovFor(ctx.aspect);
}

const ease = (k: number) => 1 - (1 - Math.max(0, Math.min(1, k))) ** 2;

/** Over a fighter's shoulder toward the other one. */
function overShoulder(me: Spot, other: Spot, out: CameraFrame) {
  const [fx, , fz] = me.facing;
  // The fighter's right (facing × up), so the camera sits off the sword arm.
  const rx = -fz;
  const rz = fx;
  set(out.pos, me.pos[0] - fx * 2 + rx * 0.9, me.pos[1] + 1.75, me.pos[2] - fz * 2 + rz * 0.9);
  set(out.look, other.pos[0], other.pos[1] + 0.75, other.pos[2]);
  out.fov = 1;
  out.roll = 0;
}

/**
 * The wide shot for a canvas of `aspect` whose clear band is `clear`: the chosen view for that shape (wideDir)
 * moved back until both fighters' boxes, feet (or a wide canvas's crop: NEAR_CROP) to raised weapon,
 * and every point in `keep` (the dice's landing spots, dice.ts DICE_REACH) fit inside the band with a
 * margin, and slid until they sit in its middle. A few rounds of fitting, since perspective is not
 * linear; the runtime calls it only when the canvas or the band changes.
 */
export function fitWide(aspect: number, clear: StageWindow, near: Spot, far: Spot, out: CameraFrame, view: StageView = "behind", keep: readonly Readonly<Vec3>[] = []): CameraFrame {
  // How far up each fighter's box starts (its feet, or the crop a wide canvas allows).
  const crop = Math.max(0, Math.min(1, (aspect - CROP_FROM) / (CROP_FULL - CROP_FROM)));
  const nearFloor = crop * (view === "side" ? SIDE_CROP : NEAR_CROP);
  const farFloor = crop * (view === "side" ? SIDE_CROP : 0);
  return fitAlong(wideDir(aspect, view), aspect, clear, near, far, nearFloor, farFloor, out, keep);
}

/**
 * The KO Print's two-shot: a square frame of both fighters where they stand now, from a three-quarter
 * angle off the fallen fighter's end (PRINT_YAW), so the four meters between them fold into the square,
 * the fallen one lies in front and the winner stands over it facing the camera (filmed from the
 * winner's end, the print showed the winner's back). The live camera at that moment is the finisher's
 * close-up, which held only the one falling. The fallen fighter's box is widened to a circle of
 * KO_SPRAWL around its feet, whichever way it fell. The print keeps a little more room at the top and
 * bottom (PRINT_BAND).
 */
const PRINT_YAW = 1.0;
const PRINT_RISE = 0.32;
const printDir = (end: 1 | -1): Readonly<Vec3> => {
  const len = Math.hypot(1, PRINT_RISE, PRINT_YAW);
  return [1 / len, PRINT_RISE / len, (end * PRINT_YAW) / len];
};
/** Off the near end (MARK_Z.near is +z) or the far end. */
const PRINT_DIR = { near: printDir(1), far: printDir(-1) } as const;
const PRINT_BAND: StageWindow = { top: 0.06, bottom: 0.94 };
/** How far from its feet a fallen fighter can lie (the tallest Wanderer is about 1.9 m). */
const KO_SPRAWL = 1.2;
export function printFrame(near: Spot, far: Spot, fallen: Side | null, out: CameraFrame): CameraFrame {
  const keep: Vec3[] = [];
  if (fallen) {
    const p = (fallen === "near" ? near : far).pos;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      keep.push([p[0] + Math.cos(a) * KO_SPRAWL, p[1] + 0.35, p[2] + Math.sin(a) * KO_SPRAWL]);
    }
  }
  return fitAlong(PRINT_DIR[fallen ?? "near"], 1, PRINT_BAND, near, far, 0, 0, out, keep);
}

/** fitWide's fit, from direction `dir` (unit, from the scene toward the camera). */
function fitAlong(dir: Readonly<Vec3>, aspect: number, clear: StageWindow, near: Spot, far: Spot, nearFloor: number, farFloor: number, out: CameraFrame, keep: readonly Readonly<Vec3>[]): CameraFrame {
  let top = Math.max(0, Math.min(1, clear.top));
  let bottom = Math.max(top, Math.min(1, clear.bottom));
  if (bottom - top < MIN_BAND) {
    const mid = Math.min(1 - MIN_BAND / 2, Math.max(MIN_BAND / 2, (top + bottom) / 2));
    top = mid - MIN_BAND / 2;
    bottom = mid + MIN_BAND / 2;
  }
  // The band in normalized device y (+1 the top edge), less the margin.
  const band = (bottom - top) * 2;
  const yTop = 1 - top * 2 - band * FIT_MARGIN;
  const yBot = 1 - bottom * 2 + band * FIT_MARGIN;
  const xMax = 1 - FIT_MARGIN * 2;
  const tanV = Math.tan((fovFor(aspect) * WIDE_LENS * Math.PI) / 360);
  const tanH = tanV * aspect;
  // The camera's axes: forward (toward the scene), right, and up.
  const [dx, dy, dz] = dir;
  const fw: Vec3 = [-dx, -dy, -dz];
  const rl = Math.hypot(fw[2], fw[0]);
  const rt: Vec3 = [-fw[2] / rl, 0, fw[0] / rl];
  const up: Vec3 = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];

  const look: Vec3 = [(near.pos[0] + far.pos[0]) / 2, (near.pos[1] + far.pos[1]) / 2 + FIGURE_TOP / 2, (near.pos[2] + far.pos[2]) / 2];
  let dist = 9;
  for (let round = 0; round < 8; round++) {
    const cx = look[0] + dx * dist;
    const cy = look[1] + dy * dist;
    const cz = look[2] + dz * dist;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const s of [near, far])
      for (const ox of [-FIGURE_HALF, FIGURE_HALF])
        for (const oz of [-FIGURE_HALF, FIGURE_HALF])
          for (const oy of [s === near ? nearFloor : farFloor, FIGURE_TOP]) {
            const vx = s.pos[0] + ox - cx;
            const vy = s.pos[1] + oy - cy;
            const vz = s.pos[2] + oz - cz;
            const depth = vx * fw[0] + vy * fw[1] + vz * fw[2];
            const nx = (vx * rt[0] + vz * rt[2]) / (depth * tanH);
            const ny = (vx * up[0] + vy * up[1] + vz * up[2]) / (depth * tanV);
            x0 = Math.min(x0, nx);
            x1 = Math.max(x1, nx);
            y0 = Math.min(y0, ny);
            y1 = Math.max(y1, ny);
          }
    for (const p of keep) {
      const vx = p[0] - cx;
      const vy = p[1] - cy;
      const vz = p[2] - cz;
      const depth = vx * fw[0] + vy * fw[1] + vz * fw[2];
      const nx = (vx * rt[0] + vz * rt[2]) / (depth * tanH);
      const ny = (vx * up[0] + vy * up[1] + vz * up[2]) / (depth * tanV);
      x0 = Math.min(x0, nx);
      x1 = Math.max(x1, nx);
      y0 = Math.min(y0, ny);
      y1 = Math.max(y1, ny);
    }
    // Slide the aim so the box's middle meets the band's, then scale the distance to its size.
    const sx = ((x0 + x1) / 2) * dist * tanH;
    const sy = ((y0 + y1) / 2 - (yTop + yBot) / 2) * dist * tanV;
    for (let i = 0; i < 3; i++) look[i] += rt[i] * sx + up[i] * sy;
    dist = Math.max(MIN_DIST, dist * Math.max((x1 - x0) / (2 * xMax), (y1 - y0) / (yTop - yBot)));
  }
  set(out.pos, look[0] + dx * dist, look[1] + dy * dist, look[2] + dz * dist);
  set(out.look, look[0], look[1], look[2]);
  out.fov = WIDE_LENS;
  out.roll = 0;
  return out;
}

export function shotFrame(shot: CameraShot, ctx: ShotContext, out: CameraFrame): CameraFrame {
  const f = ctx.focus;
  const wide = ctx.wide;
  out.roll = 0;
  switch (shot) {
    case "wide":
      return copyFrame(wide, out);
    case "over-near":
      overShoulder(ctx.near, ctx.far, out);
      return out;
    case "over-far":
      overShoulder(ctx.far, ctx.near, out);
      return out;
    case "crit-push": {
      const c = CLOSE["crit-impact"][ctx.view];
      boxShot(ctx, f, around(ctx, f, c.theta, dir), PUSH_BOX, PUSH_LENS, c.eye, c.aim, out);
      return out;
    }
    case "ko-orbit": {
      // Start from the side the wide camera sees the fallen fighter, then turn slowly around them.
      const a0 = Math.atan2(wide.pos[2] - f.pos[2], wide.pos[0] - f.pos[0]);
      const a = a0 + KO_TURN * ctx.t;
      set(out.pos, f.pos[0] + Math.cos(a) * KO_RADIUS, f.pos[1] + KO_HEIGHT, f.pos[2] + Math.sin(a) * KO_RADIUS);
      set(out.look, f.pos[0], f.pos[1] + 0.45, f.pos[2]);
      out.fov = 1;
      return out;
    }
    case "dice": {
      const d = ctx.dice;
      const push = ctx.aspect >= 1 ? DICE_PUSH : 0;
      for (let i = 0; i < 3; i++) {
        out.look[i] = wide.look[i] + (d[i] - wide.look[i]) * DICE_LEAN;
        out.pos[i] = wide.pos[i] + (out.look[i] - wide.pos[i]) * push;
      }
      out.fov = wide.fov;
      return out;
    }
    case "special": {
      // A hero shot: in front of the caster and off to their right, looking back at them, waist up.
      const [fx, , fz] = f.facing;
      const rx = -fz;
      const rz = fx;
      set(out.pos, f.pos[0] + fx * SPECIAL_OUT + rx * SPECIAL_SIDE, f.pos[1] + 1.75, f.pos[2] + fz * SPECIAL_OUT + rz * SPECIAL_SIDE);
      set(out.look, f.pos[0], f.pos[1] + CHEST + 0.15, f.pos[2]);
      out.fov = 1;
      return out;
    }
    case "crit-windup":
    case "crit-impact": {
      // The windup on the attacker as they coil; the impact on the one hit, from the attacker's side.
      const c = CLOSE[shot][ctx.view];
      const creep = (shot === "crit-windup" ? WINDUP_CREEP : IMPACT_CREEP) * ease(ctx.t / PUSH_SEC);
      boxShot(ctx, f, around(ctx, f, c.theta, dir), c.box, c.lens, c.eye, c.aim, out, creep);
      out.roll = c.roll;
      return out;
    }
    case "finisher": {
      const theta = Math.max(FINISH_MIN, FINISH_THETA[ctx.view] - FINISH_TURN * ctx.t);
      boxShot(ctx, f, around(ctx, f, theta, dir), FINISH_BOX, FINISH_LENS, FINISH_EYE, FINISH_AIM, out);
      out.roll = FINISH_ROLL;
      return out;
    }
    case "victory": {
      const c = VICTORY[ctx.view];
      const k = ease(ctx.t / (Number.isFinite(ctx.len) && ctx.len > 0 ? ctx.len : VICTORY_SEC));
      const { from, to } = VICTORY_BOX;
      victoryBox[0] = from[0] + (to[0] - from[0]) * k;
      victoryBox[1] = from[1] + (to[1] - from[1]) * k;
      boxShot(ctx, f, around(ctx, f, c.theta, dir), victoryBox, VICTORY_LENS, c.eye, c.aim, out, VICTORY_PULL * k);
      return out;
    }
    case "intro":
      return introFrame(ctx, out);
  }
}

/** The intro crane at ctx.t (see INTRO_SEC): a swing round the wide shot's aim, from high and out to it. */
function introFrame(ctx: ShotContext, out: CameraFrame): CameraFrame {
  const wide = ctx.wide;
  const len = Number.isFinite(ctx.len) && ctx.len > 0 ? ctx.len : INTRO_SEC;
  const hold = Math.min(INTRO_HOLD, len * 0.2);
  const u = Math.max(0, Math.min(1, (ctx.t - hold) / (len - hold)));
  if (u >= 1) return copyFrame(wide, out);
  const k = easeSwing(u);
  const kl = easeSwing(Math.min(1, u * INTRO_LEAD));
  const x = wide.pos[0] - wide.look[0];
  const y = wide.pos[1] - wide.look[1];
  const z = wide.pos[2] - wide.look[2];
  const turnW = Math.atan2(x, z);
  const riseW = Math.atan2(y, Math.hypot(x, z));
  const distW = Math.hypot(x, y, z);
  // Swung round toward +x (the far end, side-on), from high and further out.
  const turn = turnW + INTRO_TURN * (1 - k);
  const riseFrom = Math.max(riseW, Math.min(INTRO_RISE_MAX, riseW + INTRO_RISE));
  const rise = riseFrom + (riseW - riseFrom) * k;
  const dist = distW * (INTRO_OUT + (1 - INTRO_OUT) * k);
  const flat = Math.cos(rise) * dist;
  set(out.pos, wide.look[0] + Math.sin(turn) * flat, wide.look[1] + Math.sin(rise) * dist, wide.look[2] + Math.cos(turn) * flat);
  for (let i = 0; i < 3; i++) out.look[i] = wide.look[i] + INTRO_LOOK[i] * (1 - kl);
  const fovFrom = Math.min(1, wide.fov * INTRO_LENS);
  out.fov = fovFrom + (wide.fov - fovFrom) * k;
  out.roll = 0;
  return out;
}

/** How long a change of view takes to swing round, in wall seconds. */
export const VIEW_SWING = 0.9;

/** Ease in and out (cubic), for the view swing: it starts and lands gently. */
export function easeSwing(k: number): number {
  const t = Math.max(0, Math.min(1, k));
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * A wide shot `k` of the way from `a` to `b` (both from fitWide), swung round the aim on an arc:
 * turn, rise and distance blend, not the straight line between the two positions, which cut in close
 * over the deck between the behind and side views.
 */
export function blendWide(a: CameraFrame, b: CameraFrame, k: number, out: CameraFrame): CameraFrame {
  const polar = (f: CameraFrame) => {
    const x = f.pos[0] - f.look[0];
    const y = f.pos[1] - f.look[1];
    const z = f.pos[2] - f.look[2];
    return { turn: Math.atan2(x, z), rise: Math.atan2(y, Math.hypot(x, z)), dist: Math.hypot(x, y, z) };
  };
  const pa = polar(a);
  const pb = polar(b);
  let dTurn = pb.turn - pa.turn;
  if (dTurn > Math.PI) dTurn -= 2 * Math.PI;
  if (dTurn < -Math.PI) dTurn += 2 * Math.PI;
  const turn = pa.turn + dTurn * k;
  const rise = pa.rise + (pb.rise - pa.rise) * k;
  const dist = pa.dist + (pb.dist - pa.dist) * k;
  const lx = a.look[0] + (b.look[0] - a.look[0]) * k;
  const ly = a.look[1] + (b.look[1] - a.look[1]) * k;
  const lz = a.look[2] + (b.look[2] - a.look[2]) * k;
  const flat = Math.cos(rise) * dist;
  set(out.pos, lx + Math.sin(turn) * flat, ly + Math.sin(rise) * dist, lz + Math.cos(turn) * flat);
  set(out.look, lx, ly, lz);
  out.fov = a.fov + (b.fov - a.fov) * k;
  out.roll = a.roll + (b.roll - a.roll) * k;
  return out;
}

/**
 * Shots the camera cuts into and out of instead of blending. The hero shot and the low cut-scene
 * shots sit between or beside the fighters, so a blend would sweep the camera through a fighter's
 * hat or under the deck; a cut is also the point of them (the crit's windup and impact are two hard
 * cuts). The intro cuts in to its first frame and lands exactly on the wide shot, so its cut out is
 * invisible.
 */
const CUTS: ReadonlySet<CameraShot> = new Set<CameraShot>(["special", "crit-windup", "crit-impact", "finisher", "victory", "intro"]);

/** Whether the camera cuts to `to` instead of blending. */
export function cutsTo(from: CameraShot | null, to: CameraShot): boolean {
  return from !== to && ((from !== null && CUTS.has(from)) || CUTS.has(to));
}

/**
 * Whether the camera rides the shot exactly instead of damping toward it: the intro crane is the
 * move itself, and damping would leave it short of the wide shot when it ends.
 */
export function rides(shot: CameraShot): boolean {
  return shot === "intro";
}

/**
 * How fast the camera settles on a new shot, per second. A crit snaps in faster; the cut scenes
 * track their own creep closely, while the finisher and victory drift slow and heavy.
 */
const DAMP: Partial<Record<CameraShot, number>> = { "crit-push": 10, "crit-windup": 12, "crit-impact": 16, finisher: 4, victory: 3 };
export function dampRate(shot: CameraShot): number {
  return DAMP[shot] ?? 6;
}

/** Shake trauma a shot adds as it cuts in: the crit's landing and the knockout blow hit hardest. */
export const SHOT_TRAUMA: Partial<Record<CameraShot, number>> = { "crit-impact": 0.55, finisher: 0.6 };

/**
 * Inside this distance from its aim the shake's offset shrinks with it, so a close shot jolts by
 * about the wide shot's angle; at full size a crit's 13 cm kick filled a close-up with blur.
 */
export const SHAKE_NEAR = 6;

/** Move `cur` toward `target` by exponential damping over `dt` seconds. */
export function dampFrame(cur: CameraFrame, target: CameraFrame, k: number, dt: number): CameraFrame {
  const w = 1 - Math.exp(-k * Math.max(0, dt));
  for (let i = 0; i < 3; i++) {
    cur.pos[i] += (target.pos[i] - cur.pos[i]) * w;
    cur.look[i] += (target.look[i] - cur.look[i]) * w;
  }
  cur.fov += (target.fov - cur.fov) * w;
  cur.roll += (target.roll - cur.roll) * w;
  return cur;
}

export function copyFrame(from: CameraFrame, to: CameraFrame): CameraFrame {
  set(to.pos, from.pos[0], from.pos[1], from.pos[2]);
  set(to.look, from.look[0], from.look[1], from.look[2]);
  to.fov = from.fov;
  to.roll = from.roll;
  return to;
}

/**
 * Vertical field of view in degrees that keeps a fixed horizontal view (28 degrees) on a tall phone
 * and a fixed vertical one on a wide screen, so both fighters fit either way.
 */
export function fovFor(aspect: number): number {
  const half = (14 * Math.PI) / 180;
  const v = (2 * Math.atan(Math.tan(half) / Math.max(0.1, aspect)) * 180) / Math.PI;
  return Math.min(62, Math.max(34, v));
}

/** Shake trauma lost per second (a full 1 dies away in well under a second). */
export const TRAUMA_DECAY = 1.6;

export function decayTrauma(trauma: number, dt: number): number {
  return Math.max(0, trauma - TRAUMA_DECAY * dt);
}

/**
 * Camera offset (meters) and roll (radians) for a trauma level at wall time `t` seconds. Square of
 * trauma, so small hits barely nudge and a crit kicks; smooth sines, not white noise.
 */
export function shake(trauma: number, t: number, out: { offset: Vec3; roll: number }): void {
  const a = trauma * trauma;
  set(
    out.offset,
    a * 0.09 * (Math.sin(t * 37.1) + 0.5 * Math.sin(t * 61.7 + 1.3)),
    a * 0.07 * (Math.sin(t * 43.3 + 2.1) + 0.5 * Math.sin(t * 71.9)),
    0,
  );
  out.roll = a * 0.025 * Math.sin(t * 29.3 + 0.7);
}

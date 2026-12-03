// The stage's one frame loop, outside React: it fills a three.js scene (arena, fighters, effects,
// lights) and owns the camera and a StageModel, and each frame turns the model's state into
// transforms. The BattleStage component only mounts it and forwards prop changes.
import { Color, DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Vector3, type Mesh, type Scene } from "three";
import { NO_DYES, gearIn, type DyeSet, type Gear } from "../../shared/engine/content/cosmetics";
import type { ArenaId, CameraShot, FighterStatus, Playback, Quality, Side, StageView, StageWindow, WandererId } from "./contracts";
import { DAWN_LIGHT, buildArena, buildBlobShadow, deckY, type Arena } from "./arena";
import { DICE_REACH, buildDie, diceAim, disposeDie, newDiePose, poseDie } from "./dice";
import { DICE_AIM, FACING, MARK_X, MARK_Z, SHAKE_NEAR, SHOT_TRAUMA, VIEW_SWING, blendWide, copyFrame, cutsTo, dampFrame, dampRate, easeSwing, fitWide, fovFor, newFrame, printFrame, rides, shake, shotFrame, type CameraFrame, type ShotContext, type Spot } from "./camera";
import { buildFighter, type FighterModel } from "./fighterModel";
import { FxPools } from "./fx/pool";
import { fxTrauma, hashString, spawnFx, type FxAnchors, type Vec3 } from "./fx/spawn";
import { fxSpec } from "./fx/spec";
import { EMOTE_ANIM, evalTrack } from "./poses";
import { preloadCardProps } from "./propMeshes";
import { PROP_INFO } from "./propModels";
import { newPose } from "./rig";
import { StageModel, type RestPose } from "./stageState";
import { FOREGROUND_X, NO_CUT, foregroundCut } from "./toon";
import { WANDERERS } from "./wanderers";
import { Wards, type WardPlaces } from "./wards";

const SIDES = ["near", "far"] as const;
/** The crit's lens snap: the field of view narrows by this share at the kick's peak and eases back. */
const KICK_FOV = 0.1;
/**
 * The KO Print keeps the knockout blow, not the fall after it: it is taken this many stage ms after
 * the finisher lands. Earlier, the finisher's white flash (life 200) and bloom bury both fighters in
 * one white blaze; by 440 the gold rings have opened around the one falling, the shards, ink and the
 * second spark burst are in the air, and the body is still mid-tumble. The shards and rings die from
 * 700, and by then the fall is over. Slow motion makes this about 1.3 s on the wall.
 */
export const KO_PRINT_AFTER = 440;
/**
 * The body tint of a fighter's strongest lasting state (StageModel.topStatus), as a color and how
 * far toward it the toon base leans. Faint (about a fifth) so the Wanderer and their dyes still read
 * under it; the `status:*` aura carries the rest. Poison is a sick green, the hex a curse purple,
 * the oath iron gold, the war cry blood red, the rally ember orange, Regen a leaf jade.
 */
export const STATUS_TINT: Readonly<Record<FighterStatus, { color: number; amount: number }>> = {
  poison: { color: 0x6fdc4a, amount: 0.24 },
  hex: { color: 0x9a4adf, amount: 0.22 },
  oath: { color: 0xe0b44a, amount: 0.16 },
  "battle-cry": { color: 0xe0402c, amount: 0.18 },
  rally: { color: 0xf08a2c, amount: 0.14 },
  regen: { color: 0x4fd39a, amount: 0.12 },
};

export interface RuntimeOptions {
  /** The province's arena (default nihonbashi). */
  arena?: ArenaId;
  wanderers: Record<Side, WandererId>;
  /** Each side's dyes (as made when absent). */
  dyes?: Record<Side, DyeSet>;
  /** Each side's gear (none when absent): its mask, back item and finishes, and the dice it rolls. */
  gear?: Record<Side, Gear>;
  quality: Quality;
  reducedMotion: boolean;
  rest: Record<Side, RestPose>;
}

interface DieSlot {
  die: Group;
  shadow: Mesh;
  /** The dice skin it was built in: a die is drawn by a slot of its roller's skin. */
  skin: string;
  taken: boolean;
}

interface FighterSlot {
  model: FighterModel;
  wanderer: WandererId;
  shadow: Mesh;
  flash: number;
  /** The status tint last applied (StageModel.topStatus), so it is set only on a change. */
  tint: FighterStatus | null;
}

const v = new Vector3();

export class StageRuntime {
  /** Everything the stage adds to the scene, so dispose takes it all back out. */
  readonly root = new Group();
  readonly camera = new PerspectiveCamera(40, 1, 0.1, 400);
  readonly model: StageModel;
  private readonly scene: Scene;
  private arena: Arena;
  private arenaId: ArenaId;
  private readonly hemi: HemisphereLight;
  private readonly sun: DirectionalLight;
  private pools: FxPools;
  private readonly wards: Wards;
  /** Where the wards stand: live chests and marks, read each frame. */
  private readonly wardPlaces: WardPlaces = {
    chest: (side, out) => this.worldOf(side, "chest", out),
    spot: (side) => this.spots[side].pos,
  };
  private quality: Quality;
  private readonly fighters: Record<Side, FighterSlot>;
  private readonly dyes: Record<Side, DyeSet> = { near: NO_DYES, far: NO_DYES };
  private readonly gear: Record<Side, Gear> = { near: {}, far: {} };
  private readonly pose = newPose();
  private readonly cam = newFrame();
  private readonly target = newFrame();
  private readonly shakeOut = { offset: [0, 0, 0] as Vec3, roll: 0 };
  private readonly spots: Record<Side, Spot> = {
    near: { pos: [MARK_X.near, 0, MARK_Z.near], facing: [...FACING.near] },
    far: { pos: [MARK_X.far, 0, MARK_Z.far], facing: [...FACING.far] },
  };
  /** The marks themselves, feet on the deck: the wide shot fits these, not the moving fighters. */
  private readonly marks: Record<Side, Spot> = {
    near: { pos: [MARK_X.near, deckY(MARK_Z.near), MARK_Z.near], facing: [...FACING.near] },
    far: { pos: [MARK_X.far, deckY(MARK_Z.far), MARK_Z.far], facing: [...FACING.far] },
  };
  private clear: StageWindow = { top: 0, bottom: 1 };
  private view: StageView = "behind";
  /** The chosen view's wide shot, fitted; shotCtx.wide is this, or a swing toward it. */
  private readonly wideTo = newFrame();
  /** A change of view in progress: the wide shot it left and when (wall seconds, NaN until the next frame). */
  private swing: { from: CameraFrame; at: number } | null = null;
  /** What the wide shot was last fitted to, so it is fitted again only when that changes. */
  private wideKey = "";
  private readonly shotCtx: ShotContext;
  private readonly anchors: FxAnchors = {
    from: [0, 0, 0],
    fromHead: [0, 0, 0],
    fromGround: [0, 0, 0],
    fromHand: [0, 0, 0],
    hit: [0, 0, 0],
    hitHead: [0, 0, 0],
    hitGround: [0, 0, 0],
    mid: [0, 0, 0],
    dir: [0, 0, 1],
  };
  private snapped = false;
  private lastShot: CameraShot | null = null;
  private lastStage = 0;
  private envTime = 0;
  private fov = 0;
  /** Die meshes, made as the first rolls need them and reused after. */
  private readonly dieSlots: DieSlot[] = [];
  private readonly diePose = newDiePose();
  private readonly camAt: Vec3 = [0, 0, 0];
  /** The latest finisher's landing (stage ms), and whether its KO Print moment has been taken. */
  private koAt: number | null = null;
  private koTaken = false;
  /** Who that finisher felled, so the KO Print leaves room for where they lie. */
  private koSide: Side | null = null;
  /** The KO Print's own camera: a square two-shot, never the live cut scene's close-up. */
  private readonly printCam = new PerspectiveCamera(40, 1, 0.1, 400);
  private readonly printAt = newFrame();

  constructor(scene: Scene, opts: RuntimeOptions) {
    this.scene = scene;
    this.quality = opts.quality;
    this.model = new StageModel(opts.rest, opts.reducedMotion);
    this.shotCtx = { near: this.spots.near, far: this.spots.far, focus: this.spots.near, t: 0, len: Infinity, dice: [...DICE_AIM], wide: newFrame(), view: "behind", aspect: 1 };

    // One sky light and one sun, nothing else (a mid phone holds 60 fps). Intensities keep the
    // brightest lit washi just under the bloom threshold, so only effects glow; each arena tints them
    // to its hour (arena.ts ArenaLight, shone by stageLight).
    scene.add(this.root);
    this.hemi = new HemisphereLight(new Color(DAWN_LIGHT.sky), new Color(DAWN_LIGHT.ground), DAWN_LIGHT.hemi);
    this.root.add(this.hemi);
    this.sun = new DirectionalLight(new Color(DAWN_LIGHT.sun), DAWN_LIGHT.sunIntensity);
    this.sun.position.set(-4, 9, 6);
    this.root.add(this.sun, this.sun.target);

    this.arenaId = opts.arena ?? "nihonbashi";
    this.arena = this.mountArena(this.arenaId, opts.quality);
    this.pools = new FxPools(opts.quality);
    this.pools.addTo(this.root);
    this.wards = new Wards(this.root);

    if (opts.dyes) this.dyes = { ...opts.dyes };
    if (opts.gear) this.gear = { ...opts.gear };
    this.fighters = {
      near: this.makeFighter("near", opts.wanderers.near),
      far: this.makeFighter("far", opts.wanderers.far),
    };
  }

  // ---- inputs ----------------------------------------------------------------------------------

  setPlayback(pb: Playback | null): void {
    // The turn's props start loading now; the graybox holds the hand for the few frames they take.
    if (pb) preloadCardProps(pb.plan.cues.flatMap((c) => (c.kind === "anim" && c.card ? [c.card] : [])));
    this.model.setPlayback(pb);
  }

  setRest(rest: Record<Side, RestPose>): void {
    this.model.setRest(rest);
  }

  /** Each fighter's lasting states between turns (StageProps.statuses). */
  setStatuses(statuses: Record<Side, readonly FighterStatus[]>): void {
    this.model.setStatuses(statuses);
  }

  /** The band of the canvas the HUD leaves clear (StageProps.clear). */
  setClear(clear: StageWindow | undefined): void {
    this.clear = clear ?? { top: 0, bottom: 1 };
  }

  /** The player's wide view (StageProps.view): swings round to it, or cuts with reduced motion. */
  setView(view: StageView | undefined): void {
    const next = view ?? "behind";
    if (next === this.view) return;
    this.view = next;
    if (!this.snapped) return;
    if (this.model.reducedMotion) {
      this.swing = null;
      this.snapped = false;
    } else {
      this.swing = { from: copyFrame(this.shotCtx.wide, newFrame()), at: Number.NaN };
    }
  }

  /** A Fan pose (StageProps.emote) by its EMOTES id; anything that isn't a pose is ignored. */
  emote(side: Side, id: string): void {
    const anim = EMOTE_ANIM[id];
    if (anim) this.model.emote(side, anim);
  }

  setReducedMotion(reduced: boolean): void {
    this.model.reducedMotion = reduced;
  }

  /** A side's dyes: kept for that side, so a new Wanderer there wears them too. */
  setDyes(side: Side, dyes: DyeSet): void {
    this.dyes[side] = dyes;
    this.fighters[side].model.setDyes(dyes);
  }

  /** A side's gear: kept for that side, so a new Wanderer there wears it, and its dice roll in it. */
  setGear(side: Side, gear: Gear): void {
    this.gear[side] = gear;
    this.fighters[side].model.setGear(gear);
  }

  /** The status tint last put on the side's fighter (for tests). */
  tintOf(side: Side): FighterStatus | null {
    return this.fighters[side].tint;
  }

  /** The side's gear as the runtime keeps it (for tests). */
  gearOf(side: Side): Gear {
    return this.gear[side];
  }

  setWanderer(side: Side, id: WandererId): void {
    const slot = this.fighters[side];
    if (slot.wanderer === id) return;
    slot.model.dispose();
    slot.shadow.removeFromParent();
    this.fighters[side] = this.makeFighter(side, id);
  }

  setArena(id: ArenaId): void {
    if (id === this.arenaId) return;
    this.arenaId = id;
    this.arena.root.removeFromParent();
    this.arena.dispose();
    this.arena = this.mountArena(id, this.quality);
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.arena.root.removeFromParent();
    this.arena.dispose();
    this.arena = this.mountArena(this.arenaId, q);
    this.pools.dispose();
    this.pools = new FxPools(q);
    this.pools.addTo(this.root);
  }

  // ---- the frame -------------------------------------------------------------------------------

  /** One frame: `wallDt` real ms since the last, `wallSec` real time, `aspect` of the canvas. */
  frame(wallDt: number, wallSec: number, aspect: number): void {
    const m = this.model;
    m.update(wallDt);
    const now = m.now;
    const stageDt = Math.min(0.1, Math.max(0, (now - this.lastStage) / 1000));
    this.lastStage = now;

    for (const s of SIDES) this.poseFighter(s, now);
    this.root.updateMatrixWorld();
    for (const s of SIDES) {
      this.fighters[s].model.settleProps();
      this.placeShadow(s);
    }

    this.drawDice(now);
    this.spawnQueued();
    this.pools.frame(now);
    this.wards.frame(now, this.wardPlaces);

    const envDt = (wallDt / 1000) * m.envRate();
    this.envTime += envDt;
    this.arena.update(this.envTime, envDt);

    this.updateCamera(stageDt, wallSec, aspect);
  }

  /**
   * True once per knockout: on the first frame KO_PRINT_AFTER past the finisher's landing, so the
   * caller draws the KO Print from this frame's scene and camera. A later finisher (a replay's
   * Watch again) arms it again.
   */
  koPrintDue(): boolean {
    if (this.koAt === null || this.koTaken || this.model.now < this.koAt + KO_PRINT_AFTER) return false;
    this.koTaken = true;
    return true;
  }

  /** A finisher has played and its KO Print moment is still to come. */
  koPrintPending(): boolean {
    return this.koAt !== null && !this.koTaken;
  }

  /**
   * Run `draw` with the KO Print's camera: both fighters where they stand now, square, from the
   * three-quarter angle of `printFrame`, with the near railing cut away (it stands between that angle
   * and the fighters) and only the effects a still frame can carry (fx/pool.ts PRINT_SPARKS).
   * The live camera and effects are back as they were when it returns.
   */
  forPrint<T>(draw: (camera: PerspectiveCamera) => T): T {
    const f = printFrame(this.spots.near, this.spots.far, this.koSide, this.printAt);
    const c = this.printCam;
    c.position.set(f.pos[0], f.pos[1], f.pos[2]);
    c.lookAt(f.look[0], f.look[1], f.look[2]);
    c.fov = fovFor(1) * f.fov;
    c.aspect = 1;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const cut = foregroundCut.value;
    foregroundCut.value = FOREGROUND_X;
    this.pools.setPrintOnly(true);
    this.wards.setHidden(true);
    try {
      return draw(c);
    } finally {
      foregroundCut.value = cut;
      this.pools.setPrintOnly(false);
      this.wards.setHidden(false);
    }
  }

  dispose(): void {
    foregroundCut.value = NO_CUT;
    this.model.dispose();
    for (const s of SIDES) {
      this.fighters[s].model.dispose();
      const sh = this.fighters[s].shadow;
      sh.removeFromParent();
      sh.geometry.dispose();
      (sh.material as { dispose(): void }).dispose();
    }
    for (const d of this.dieSlots) {
      disposeDie(d.die);
      d.shadow.geometry.dispose();
      (d.shadow.material as { dispose(): void }).dispose();
    }
    this.pools.dispose();
    this.wards.dispose();
    this.arena.root.removeFromParent();
    this.arena.dispose();
    this.root.removeFromParent();
    if (this.scene.fog === this.arena.fog) this.scene.fog = null;
  }

  // ---- internals -------------------------------------------------------------------------------

  /** Build an arena into the scene: its fog, and the sky light and sun tinted to its hour. */
  private mountArena(id: ArenaId, q: Quality): Arena {
    const a = buildArena(id, q);
    this.root.add(a.root);
    this.scene.fog = a.fog;
    this.hemi.color.set(a.light.sky);
    this.hemi.groundColor.set(a.light.ground);
    this.hemi.intensity = a.light.hemi;
    this.sun.color.set(a.light.sun);
    this.sun.intensity = a.light.sunIntensity;
    return a;
  }

  private makeFighter(side: Side, id: WandererId): FighterSlot {
    const model = buildFighter(WANDERERS[id]);
    model.setDyes(this.dyes[side]);
    model.setGear(this.gear[side]);
    model.root.position.set(MARK_X[side], deckY(MARK_Z[side]), MARK_Z[side]);
    // The model looks down its +z; turn it to face the other mark.
    model.root.rotation.y = Math.atan2(FACING[side][0], FACING[side][2]);
    this.root.add(model.root);
    const shadow = buildBlobShadow();
    this.root.add(shadow);
    // Whatever the old model held, the new one holds too.
    const held = this.model.fighters[side];
    model.setProp(held.prop, held.card);
    return { model, wanderer: id, shadow, flash: -1, tint: null };
  }

  private poseFighter(side: Side, now: number): void {
    const f = this.model.fighters[side];
    const slot = this.fighters[side];
    const fm = slot.model;
    evalTrack(f.track, now, this.pose);
    fm.applyPose(this.pose);
    // The fighter's feet follow the arch: lift the root to the deck under the hips.
    const z = MARK_Z[side] + FACING[side][2] * this.pose[2] * fm.look.height;
    fm.root.position.y = deckY(z);
    fm.setProp(f.prop, f.card);
    fm.setPropVisible(this.model.propShown(side));
    const flash = this.model.flash(side);
    if (flash !== slot.flash) {
      fm.setFlash(flash);
      slot.flash = flash;
    }
    const tint = this.model.topStatus(side);
    if (tint !== slot.tint) {
      const t = tint ? STATUS_TINT[tint] : null;
      fm.setTint(t ? t.color : 0xffffff, t ? t.amount : 0);
      slot.tint = tint;
    }
  }

  private placeShadow(side: Side): void {
    const fm = this.fighters[side].model;
    fm.joints.hips.getWorldPosition(v);
    const sh = this.fighters[side].shadow;
    const lift = Math.max(0, v.y - deckY(v.z) - 0.85);
    sh.position.set(v.x, deckY(v.z) + 0.012, v.z);
    const s = (0.95 + fm.look.bulk * 0.25) * fm.look.height * Math.max(0.6, 1 - lift * 0.6);
    sh.scale.set(s, s * 0.85, 1);
    this.spots[side].pos[0] = v.x;
    this.spots[side].pos[1] = deckY(v.z);
    this.spots[side].pos[2] = v.z;
  }

  private drawDice(now: number): void {
    const dice = this.model.dice;
    const p = this.diePose;
    for (const s of this.dieSlots) s.taken = false;
    for (const d of dice) {
      // It leaves from the hand it was thrown with (the roller's right).
      d.from ??= this.worldOf(d.side, "handR", [0, 0, 0]);
      const c = this.camera.position;
      this.camAt[0] = c.x;
      this.camAt[1] = c.y;
      this.camAt[2] = c.z;
      // A landed die stands up to show its face to the camera.
      if (!poseDie(d, now, p, this.camAt)) continue;
      const slot = this.dieSlot(gearIn(this.gear[d.side], "diceSkin"));
      slot.taken = true;
      slot.die.visible = slot.shadow.visible = true;
      slot.die.position.set(p.pos[0], p.pos[1], p.pos[2]);
      slot.die.quaternion.copy(p.quat);
      slot.die.scale.setScalar(p.scale);
      slot.shadow.position.set(p.pos[0], deckY(p.pos[2]) + 0.012, p.pos[2]);
      const s = 0.3 * p.scale * Math.max(0.4, 1 - p.lift * 0.8);
      slot.shadow.scale.set(s, s, 1);
    }
    for (const s of this.dieSlots) if (!s.taken) s.die.visible = s.shadow.visible = false;
  }

  /** A die in `skin` not yet drawn this frame (in a steady order, so a die keeps its slot). */
  private dieSlot(skin: string): DieSlot {
    for (const s of this.dieSlots) if (!s.taken && s.skin === skin) return s;
    const slot = { die: buildDie(skin), shadow: buildBlobShadow(), skin, taken: false };
    this.root.add(slot.die, slot.shadow);
    this.dieSlots.push(slot);
    return slot;
  }

  private worldOf(side: Side, joint: "chest" | "head" | "handR" | "handL", out: Vec3, lift = 0): Vec3 {
    this.fighters[side].model.joints[joint].getWorldPosition(v);
    out[0] = v.x;
    out[1] = v.y + lift;
    out[2] = v.z;
    return out;
  }

  private spawnQueued(): void {
    const q = this.model.fxQueue;
    if (q.length === 0) return;
    const a = this.anchors;
    for (const e of q) {
      if (e.fx === "finisher") {
        this.koAt = e.at;
        this.koTaken = false;
        this.koSide = e.to ?? null;
      }
      const spec = fxSpec(e.fx);
      const from = e.from;
      const hitSide = e.to ?? e.from;
      const held = this.model.fighters[from].prop;
      const hand = held ? PROP_INFO[held].hand : "R";
      this.worldOf(from, "chest", a.from);
      this.worldOf(from, "head", a.fromHead, 0.12);
      this.worldOf(from, hand === "R" ? "handR" : "handL", a.fromHand);
      const fs = this.spots[from].pos;
      a.fromGround[0] = fs[0];
      a.fromGround[1] = fs[1] + 0.03;
      a.fromGround[2] = fs[2];
      this.worldOf(hitSide, "chest", a.hit);
      this.worldOf(hitSide, "head", a.hitHead, 0.12);
      const hs = this.spots[hitSide].pos;
      a.hitGround[0] = hs[0];
      a.hitGround[1] = hs[1] + 0.03;
      a.hitGround[2] = hs[2];
      for (let i = 0; i < 3; i++) a.mid[i] = (a.from[i] + a.hit[i]) / 2;
      if (hitSide !== from) {
        const dx = a.hit[0] - a.from[0];
        const dz = a.hit[2] - a.from[2];
        const len = Math.hypot(dx, dz) || 1;
        a.dir[0] = dx / len;
        a.dir[1] = 0;
        a.dir[2] = dz / len;
        // The hit lands on the near surface of the target, not inside its chest.
        a.hit[0] -= a.dir[0] * 0.18;
        a.hit[2] -= a.dir[2] * 0.18;
      } else {
        const f = FACING[from];
        a.dir[0] = f[0];
        a.dir[1] = 0;
        a.dir[2] = f[2];
      }
      spawnFx(
        spec,
        {
          at: e.at,
          anchors: a,
          intensity: e.intensity,
          quality: this.quality,
          reducedMotion: this.model.reducedMotion,
          seed: hashString(e.fx) ^ Math.round(e.at),
          // An ability's cast cue carries no target; its aimed cue names whom it lands on.
          aim: e.fx.startsWith("special:") ? (e.to ? "aimed" : "cast") : undefined,
        },
        this.pools,
      );
      if (spec.ward && e.to && e.to !== from) this.wards.spawn(spec.ward, e.at, e.to, from);
      this.model.addTrauma(fxTrauma(spec, e.intensity, this.model.reducedMotion));
      if (spec.wash && !this.model.reducedMotion) this.model.startWash(e.at, spec.wash * [0.6, 0.8, 1][e.intensity - 1]);
    }
    q.length = 0;
  }

  private updateCamera(stageDt: number, wallSec: number, aspect: number): void {
    const m = this.model;
    const shot = m.currentShot();
    const ctx = this.shotCtx;
    ctx.focus = this.spots[m.focusOf(shot)];
    ctx.t = Math.max(0, (m.now - m.shot.at) / 1000);
    ctx.len = shot === m.shot.shot ? Math.max(0, (m.shot.until - m.shot.at) / 1000) : Infinity;
    ctx.view = this.view;
    ctx.aspect = aspect;
    // Once the last die has gone the aim stays put, so the camera does not swing on its way out.
    diceAim(m.dice, ctx.dice);
    const key = `${this.view} ${aspect.toFixed(3)} ${this.clear.top.toFixed(3)} ${this.clear.bottom.toFixed(3)}`;
    if (key !== this.wideKey) {
      this.wideKey = key;
      fitWide(aspect, this.clear, this.marks.near, this.marks.far, this.wideTo, this.view, DICE_REACH);
    }
    const sw = this.swing;
    if (sw && Number.isNaN(sw.at)) sw.at = wallSec;
    const k = sw ? (wallSec - sw.at) / VIEW_SWING : 1;
    if (sw && k < 1) blendWide(sw.from, this.wideTo, easeSwing(k), ctx.wide);
    else {
      this.swing = null;
      copyFrame(this.wideTo, ctx.wide);
    }
    // The side view's foreground cut flips halfway through a swing, when the camera is moving fastest.
    const side = this.view === "side" ? !this.swing || k >= 0.5 : !!this.swing && k < 0.5;
    foregroundCut.value = side ? FOREGROUND_X : NO_CUT;
    shotFrame(shot, ctx, this.target);
    if (!this.snapped || cutsTo(this.lastShot, shot) || rides(shot)) {
      copyFrame(this.target, this.cam);
      this.snapped = true;
    } else {
      dampFrame(this.cam, this.target, dampRate(shot), stageDt);
    }
    // The crit's landing and the knockout blow kick the camera as they cut in.
    if (shot !== this.lastShot) m.addTrauma(SHOT_TRAUMA[shot] ?? 0);
    this.lastShot = shot;
    const c = this.camera;
    const cam = this.cam;
    shake(m.reducedMotion ? 0 : m.trauma, wallSec, this.shakeOut);
    const o = this.shakeOut.offset;
    const near = Math.min(1, Math.hypot(cam.pos[0] - cam.look[0], cam.pos[1] - cam.look[1], cam.pos[2] - cam.look[2]) / SHAKE_NEAR);
    c.position.set(cam.pos[0] + o[0] * near, cam.pos[1] + o[1] * near, cam.pos[2] + o[2] * near);
    c.lookAt(cam.look[0], cam.look[1], cam.look[2]);
    // The cut scenes' Dutch angle, none in reduced motion (and the shake's own roll is zero there).
    const roll = this.shakeOut.roll + (m.reducedMotion ? 0 : cam.roll);
    if (roll !== 0) c.rotateZ(roll);
    const fov = fovFor(aspect) * cam.fov * (1 - KICK_FOV * m.kick());
    if (Math.abs(fov - this.fov) > 0.01 || c.aspect !== aspect) {
      this.fov = fov;
      c.fov = fov;
      c.aspect = aspect;
      c.updateProjectionMatrix();
    }
  }
}

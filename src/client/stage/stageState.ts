// What the stage shows, as plain state: the stage clock, each fighter's animation track and held
// prop, the camera shot and who it frames, queued effects, thrown dice, shake, the crit's ink wash,
// its impact frame and kick, the cut scenes' grade, and each fighter's lasting states (poison, hex…). Pure (nothing is drawn): the runtime reads it
// each frame and draws. Unit-tested against a real Playback.
//
// THE STAGE CLOCK (ms). During a turn it follows the playback clock (`base + playback.time()`), so a
// hit-stop freezes every blade and splash and slow motion slows them, with no extra work. Between
// turns, and once a turn is done, it runs on wall time so the fighters keep breathing. It never
// goes backwards, so swapping to a new turn mid-crossfade never snaps a pose.
//
// LASTING STATES. Between turns the duel screen hands over each fighter's set (setStatuses); while a
// turn plays, its `status` cues add and lift states on top. Every state a standing fighter holds
// re-spawns its `status:*` body aura every STATUS_PULSE_MS, so poison is seen bubbling on the
// poisoned for as long as it lasts; a knocked-out fighter shows none.
import type { Anim, CameraShot, Cue, FighterStatus, FxId, Playback, PropClass, Side, StageProps } from "./contracts";
import { decayTrauma } from "./camera";
import { applyDieCue, pruneDice, type DieState } from "./dice";
import { STATUS_PULSE_MS } from "./fx/spec";
import { CLIPS, advanceTrack, hitFlash, newTrack, playOn, propHidden, type Track } from "./poses";
import { PROP_INFO } from "./propModels";

export type RestPose = StageProps["pose"][Side];

/** A late fx (from a turn joined mid-way, or a skip) still plays if it fired this recently. */
export const LATE_FX_MS = 300;
/** The crit's ink wash fades over this much stage time. */
export const WASH_MS = 600;
/**
 * The impact frame holds its two-ink negative at full for this share of the cue's ms, then lets go
 * over the rest: a held flash reads as one struck frame, a fade from the start as a flicker.
 */
const IMPACT_HOLD = 0.7;
/**
 * The crit's kick after the impact frame (the lens snapping in and the radial zoom blur), in wall
 * ms: it runs through the hit-stop, which freezes the stage clock but not the eye.
 */
export const KICK_MS = 380;
/** How dark the frame's edges grade per shot (the windup's held breath), and how fast it eases, per second. */
const GRADE: Partial<Record<CameraShot, number>> = { "crit-windup": 1, finisher: 0.6 };
const GRADE_RATE = 10;
/** The cut-scene shots, which reduced motion keeps on the wide shot. */
const CINEMA_SHOTS: ReadonlySet<CameraShot> = new Set<CameraShot>(["crit-windup", "crit-impact", "finisher", "victory", "intro"]);
/** Clips that use up a consumed prop (the tea is drunk, the kunai thrown, the scroll read). */
const USES: ReadonlySet<Anim> = new Set<Anim>(["drink", "eat", "cast", "dice", "throw"]);
/**
 * A damage number shakes the camera by its size: about 0.025 trauma a point, so a 4 barely nudges
 * (shake goes as trauma squared) and a 12 kicks, on top of the hit fx's own fixed shake. Capped at
 * 0.3 so a huge crit is still read, not blurred: the crit and knockout shots add their own.
 */
export const NUMBER_SHAKE_PER = 0.025;
export const NUMBER_SHAKE_MAX = 0.3;
/**
 * The lasting states, in the order that wins the body's tint when several hold: poison first (it is
 * hurting them now), then the foe's hex, then their own boons, Regen's quiet green last.
 */
const STATUS_RANK: Readonly<Record<FighterStatus, number>> = { poison: 0, hex: 1, "battle-cry": 2, oath: 3, rally: 4, regen: 5 };
export const STATUSES: readonly FighterStatus[] = (Object.keys(STATUS_RANK) as FighterStatus[]).sort((a, b) => STATUS_RANK[a] - STATUS_RANK[b]);
const STATUS_FX = Object.fromEntries(STATUSES.map((s) => [s, `status:${s}` as const])) as Record<FighterStatus, FxId>;
const SIDES = ["near", "far"] as const;
/** Each state's last aura pulse, stage ms: NaN while it is not held. */
type HeldStatuses = Record<FighterStatus, number>;
const noStatuses = (): HeldStatuses => ({ poison: NaN, hex: NaN, "battle-cry": NaN, oath: NaN, rally: NaN, regen: NaN });

export interface FighterState {
  track: Track;
  prop: PropClass | null;
  /** The card whose model is held (the prop family's graybox stands in until it loads). */
  card: string | null;
  /** Stage ms after which a consumed prop is gone from the hand. */
  propUntil: number;
}

export interface FxEvent {
  fx: FxId;
  from: Side;
  to?: Side;
  intensity: 1 | 2 | 3;
  /** Stage ms the effect starts. */
  at: number;
}

export interface ShotState {
  shot: CameraShot;
  /** Stage ms the shot began and ends (then the camera returns to the wide shot). */
  at: number;
  until: number;
  /**
   * Who the shot frames, fixed the first time it is asked during the shot: a counter-blow landing
   * mid crit-push would otherwise swing the camera onto the other fighter.
   */
  side?: Side;
}

const other = (s: Side): Side => (s === "near" ? "far" : "near");
/** Outcomes on a target: they say who the camera's crit push should look at. */
const ON_TARGET: ReadonlySet<FxId> = new Set<FxId>(["hit", "crit", "glance", "block-full", "block-partial", "mirrored", "pierce"]);

export class StageModel {
  /** The stage clock, ms. */
  now = 0;
  readonly fighters: Record<Side, FighterState>;
  shot: ShotState = { shot: "wide", at: 0, until: Infinity };
  /** Who each focused shot is about. */
  focus: Record<"hit" | "ko" | "caster" | "winner", Side> = { hit: "far", ko: "far", caster: "near", winner: "near" };
  /** Effects to spawn; the runtime drains it every frame. */
  readonly fxQueue: FxEvent[] = [];
  /** Dice on the deck (or in the air), oldest first. */
  readonly dice: DieState[] = [];
  /** Camera shake, 0-1, decayed on wall time. */
  trauma = 0;
  /** The cinematic grade (darker, grayer edges), 0-1, eased toward the current shot's (GRADE). */
  grade = 0;
  /** Real ms since the model began: the impact frame and kick run on it, through the hit-stop. */
  private wall = 0;
  private impactAt = -Infinity;
  private impactMs = 0;
  private washAt = -Infinity;
  private washAmount = 0;
  private pb: Playback | null = null;
  private base = 0;
  private unsub: (() => void) | null = null;
  private rest: Record<Side, RestPose>;
  private held: Record<Side, HeldStatuses> = { near: noStatuses(), far: noStatuses() };
  reducedMotion: boolean;

  constructor(rest: Record<Side, RestPose>, reducedMotion = false) {
    this.rest = { ...rest };
    this.reducedMotion = reducedMotion;
    this.fighters = {
      near: { track: newTrack(rest.near, 0), prop: null, card: null, propUntil: Infinity },
      far: { track: newTrack(rest.far, 0), prop: null, card: null, propUntil: Infinity },
    };
  }

  get playback(): Playback | null {
    return this.pb;
  }

  /** Show a new turn (or none). Cues the playback has already passed are replayed, flagged late. */
  setPlayback(pb: Playback | null): void {
    if (pb === this.pb) return;
    this.unsub?.();
    this.unsub = null;
    this.pb = pb;
    if (!pb) return;
    this.base = this.now - pb.time();
    this.unsub = pb.subscribe((cue, late) => this.onCue(pb, cue, late));
  }

  setRest(rest: Record<Side, RestPose>): void {
    this.rest.near = rest.near;
    this.rest.far = rest.far;
  }

  /**
   * A Fan pose: the fighter strikes it, then drifts back to rest. Only between turns, and never by a
   * fighter who is down or whose match is over, so it can't cut into the fight's own clips.
   */
  emote(side: Side, anim: Anim): boolean {
    const t = this.fighters[side].track;
    if (this.playing() || t.anim === "ko" || this.rest[side] === "victory" || this.rest[side] === "defeat") return false;
    playOn(t, anim, this.now);
    return true;
  }

  /** Is a turn playing right now (attached and not finished)? */
  playing(): boolean {
    return this.pb !== null && !this.pb.done();
  }

  /** How fast the world moves (water, clouds): the playback rate during a turn, else 1. */
  envRate(): number {
    return this.playing() ? (this.pb as Playback).rate() : 1;
  }

  /** Advance by one frame of `wallDt` real ms. */
  update(wallDt: number): void {
    const pb = this.pb;
    if (pb && !pb.done()) this.now = Math.max(this.now, this.base + pb.time());
    else this.now += Math.max(0, Math.min(wallDt, 100));
    this.wall += Math.max(0, Math.min(wallDt, 100));
    this.trauma = decayTrauma(this.trauma, wallDt / 1000);
    const want = GRADE[this.currentShot()] ?? 0;
    this.grade += (want - this.grade) * (1 - Math.exp((-GRADE_RATE * Math.max(0, wallDt)) / 1000));
    pruneDice(this.dice, this.now);
    if (!this.playing()) this.settleRest();
    for (const s of SIDES) {
      const f = this.fighters[s];
      advanceTrack(f.track, this.now);
      if (f.prop && this.now >= f.propUntil) {
        f.prop = null;
        f.card = null;
        f.propUntil = Infinity;
      }
      if (f.track.anim !== "ko") this.pulseStatuses(s);
    }
  }

  /**
   * Each fighter's lasting states from the latest settled turn. Absent while a turn plays (the
   * stage keeps its set and that turn's cues), so a set only ever arrives between turns. A state
   * already held keeps its pulse rhythm; a new one pulses on the next frame.
   */
  setStatuses(statuses: Record<Side, readonly FighterStatus[]>): void {
    for (const s of SIDES) {
      const list = statuses[s];
      for (const st of STATUSES) this.holdStatus(s, st, list.includes(st), this.now);
    }
  }

  hasStatus(side: Side, status: FighterStatus): boolean {
    return !Number.isNaN(this.held[side][status]);
  }

  /** The state that tints the fighter's body (STATUS_RANK's order), or none. A knocked-out fighter has none. */
  topStatus(side: Side): FighterStatus | null {
    if (this.fighters[side].track.anim === "ko") return null;
    const held = this.held[side];
    for (let i = 0; i < STATUSES.length; i++) if (!Number.isNaN(held[STATUSES[i]])) return STATUSES[i];
    return null;
  }

  /** The held prop is drawn (it exists and is not in the air). */
  propShown(side: Side): boolean {
    const f = this.fighters[side];
    return f.prop !== null && !propHidden(f.track, this.now);
  }

  flash(side: Side): number {
    return hitFlash(this.fighters[side].track, this.now);
  }

  /** The crit's ink wash, 0-1. */
  wash(): number {
    const age = this.now - this.washAt;
    if (age < 0 || age > WASH_MS) return 0;
    return this.washAmount * (1 - age / WASH_MS);
  }

  /** The impact frame's two-ink negative, 0-1: held, then let go (IMPACT_HOLD). None in reduced motion. */
  impact(): number {
    const age = this.wall - this.impactAt;
    if (this.reducedMotion || age < 0 || age >= this.impactMs) return 0;
    const hold = this.impactMs * IMPACT_HOLD;
    return age < hold ? 1 : 1 - (age - hold) / (this.impactMs - hold);
  }

  /** The crit's kick after an impact frame, 1 falling to 0 over KICK_MS (squared, so it snaps). None in reduced motion. */
  kick(): number {
    const age = this.wall - this.impactAt;
    if (this.reducedMotion || age < 0 || age >= KICK_MS) return 0;
    return (1 - age / KICK_MS) ** 2;
  }

  /**
   * The shot the camera should be on now: a cue's shot until it runs out, then the wide one.
   * Reduced motion keeps the cut scenes on the wide shot (the Director already does; this holds
   * for a plan made before the setting changed).
   */
  currentShot(): CameraShot {
    const shot = this.now < this.shot.until ? this.shot.shot : "wide";
    return this.reducedMotion && CINEMA_SHOTS.has(shot) ? "wide" : shot;
  }

  /**
   * Who a shot frames: the one hit, knocked out, casting or winding up, or the winner; else the near
   * fighter. The running shot keeps whoever it framed first (ShotState.side).
   */
  focusOf(shot: CameraShot): Side {
    const s = this.shot;
    if (shot === s.shot && this.now < s.until) return (s.side ??= this.liveFocus(shot));
    return this.liveFocus(shot);
  }

  private liveFocus(shot: CameraShot): Side {
    switch (shot) {
      case "crit-push":
      case "crit-impact":
        return this.focus.hit;
      case "ko-orbit":
      case "finisher":
        return this.focus.ko;
      case "special":
      case "crit-windup":
        return this.focus.caster;
      case "victory":
        return this.focus.winner;
      default:
        return "near";
    }
  }

  addTrauma(amount: number): void {
    if (!this.reducedMotion) this.trauma = Math.min(1, this.trauma + amount);
  }

  startWash(at: number, amount: number): void {
    this.washAt = at;
    this.washAmount = amount;
  }

  dispose(): void {
    this.unsub?.();
    this.unsub = null;
    this.pb = null;
  }

  // ---- internals -------------------------------------------------------------------------------

  private onCue(pb: Playback, cue: Cue, late: boolean): void {
    if (pb !== this.pb) return;
    const at = this.base + cue.at;
    // A skip emits the rest of the turn at once: "now" is where the playback has got to.
    const now = Math.max(this.now, this.base + pb.time());
    switch (cue.kind) {
      case "anim": {
        const f = this.fighters[cue.side];
        playOn(f.track, cue.anim, at);
        if (cue.anim === "ko") this.focus.ko = cue.side;
        if (cue.prop !== undefined) {
          f.prop = cue.prop;
          f.card = cue.card ?? null;
          f.propUntil = PROP_INFO[cue.prop].consumed && USES.has(cue.anim) ? at + CLIPS[cue.anim].ms : Infinity;
        }
        break;
      }
      case "fx": {
        // An ability names whom it lands on (its target, or the caster for a self buff), so the close shot on its landing frames them.
        if (cue.to && (ON_TARGET.has(cue.fx) || cue.fx.startsWith("special:"))) this.focus.hit = cue.to;
        if (cue.fx.startsWith("special:") || cue.fx === "windup-aura") this.focus.caster = cue.from;
        // The windup names the blow's target before it lands, so the impact cut frames them even if the outcome fx comes late.
        if (cue.fx === "windup-aura" && cue.to) this.focus.hit = cue.to;
        if (cue.fx === "ko-ink") this.focus.ko = cue.from;
        // The Lucky Charm's shatter (abilityScenes iron-will) breaks it out of the hand: the charm is held
        // on "charge", not a use clip, and the glare after it names no prop, so nothing else would drop it.
        // Before the late check, so a skipped shatter still drops it.
        if (cue.fx === "saved") {
          const f = this.fighters[cue.from];
          f.prop = null;
          f.card = null;
          f.propUntil = Infinity;
        }
        if (late && now - at > LATE_FX_MS) break;
        this.fxQueue.push({ fx: cue.fx, from: cue.from, to: cue.to, intensity: cue.intensity, at });
        break;
      }
      case "dice":
        applyDieCue(this.dice, cue, at);
        break;
      case "camera":
        this.shot = { shot: cue.shot, at, until: at + cue.ms };
        break;
      case "winner":
        this.focus.winner = cue.side;
        break;
      case "status":
        // Applied even late: the state still holds after a skip. Its first aura goes at the cue's
        // time, or on the stage clock's next frame if that is long past (a skip leaves the stage
        // clock behind the playback's end, so the playback's "now" would hold the aura back).
        if (cue.status in STATUS_RANK) this.holdStatus(cue.side, cue.status, cue.on, late && now - at > LATE_FX_MS ? this.now : at);
        break;
      case "number":
        // Late numbers (a skip) are long gone: no shake.
        if (!late && (cue.tone === "damage" || cue.tone === "crit")) this.addTrauma(Math.min(NUMBER_SHAKE_MAX, cue.value * NUMBER_SHAKE_PER));
        break;
      case "impact":
        // A late impact (a turn joined mid-way, or a skip) is long gone: no flash.
        if (!late) {
          this.impactAt = this.wall;
          this.impactMs = Math.max(1, cue.ms);
        }
        break;
      default:
        // Hit-stop and slow motion bend the playback clock itself; captions, titles, the cinema
        // bars and sounds are DOM.
        break;
    }
  }

  /** Hold or lift a state; one taking hold pulses its aura from `at` (a pulse due, not yet spawned). */
  private holdStatus(side: Side, status: FighterStatus, on: boolean, at: number): void {
    const held = this.held[side];
    if (!on) held[status] = NaN;
    else if (Number.isNaN(held[status])) held[status] = at - STATUS_PULSE_MS;
  }

  /** Re-spawn each held state's body aura once its last pulse is STATUS_PULSE_MS old. No allocation but the queued event. */
  private pulseStatuses(side: Side): void {
    const held = this.held[side];
    for (let i = 0; i < STATUSES.length; i++) {
      const st = STATUSES[i];
      const last = held[st];
      if (Number.isNaN(last) || this.now - last < STATUS_PULSE_MS) continue;
      // The pulse that took hold at a cue time is drawn from that time, so it lines up with the cast.
      const at = Math.max(last + STATUS_PULSE_MS, this.now - LATE_FX_MS);
      this.fxQueue.push({ fx: STATUS_FX[st], from: side, intensity: 1, at });
      held[st] = at;
    }
  }

  /** Between turns each fighter drifts to its rest pose once its current clip has played out. */
  private settleRest(): void {
    for (const s of SIDES) {
      const want = this.rest[s];
      const t = this.fighters[s].track;
      advanceTrack(t, this.now);
      if (t.anim === want) continue;
      // A knocked-out fighter stays down for the defeat.
      if (t.anim === "ko" && want === "defeat") continue;
      const spec = CLIPS[t.anim];
      const finished = spec.loop || this.now >= t.start + spec.ms;
      if (finished) playOn(t, want, this.now);
    }
  }
}

export { other as otherSide };

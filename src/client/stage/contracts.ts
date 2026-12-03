// The stage's contract, ported from the Kitchen Labs Ukiyo Duels app (client/contracts.ts, its
// stage half): the seams between the Director, the playback clock, the 3D stage and the duel HUD.
//
// Flow of one turn: Duel.tsx sees a played turn → `planCues` (director.ts) turns its beats into
// timed Cues → `createPlayback` (clock.ts) runs them on one clock (hit-stop and slow motion bend
// that clock) → the 3D stage and the HUD both subscribe to the same Playback and stay in step.
import type { DyeSet, Gear } from "../../shared/engine/content/cosmetics";
import type { TurnBeat } from "../../shared/engine/timeline";
import type { BattleAction, SpecialId, TurnOutcome } from "../../shared/engine/turns";
import type { CardId, GildedPerk, Hand } from "../../shared/engine/types";

// ---- sides -----------------------------------------------------------------------------------

/** The viewer's fighter is always "near" (bottom of the screen, camera behind); the opponent is "far". */
export type Side = "near" | "far";

// ---- props and animation ---------------------------------------------------------------------

/** The 3D prop family a card is drawn with. Every CardId maps to exactly one (`PROP_CLASS`). */
export type PropClass =
  | "blade" // katana, swords, sickles: brush-ink slash trail
  | "heavy" // clubs, axes, hammers: shockwave and dust
  | "polearm" // spear, naginata: thrust line
  | "dagger" // tanto, dagger: quick stab
  | "bow" // arrow projectile
  | "crossbow" // bolt projectile
  | "thrown" // kunai: spinning projectile
  | "whip"
  | "shield-round"
  | "shield-tower"
  | "shield-plank"
  | "cup" // tea, drinks
  | "bowl"
  | "bottle"
  | "food"
  | "charm" // charms, mirror, bell
  | "scroll" // abilities without an object of their own
  | "dice";

export type Anim =
  | "idle"
  | "ready"
  | "walk-in"
  | "bow"
  | "slash"
  | "heavy"
  | "thrust"
  | "stab"
  | "throw"
  | "shoot"
  | "guard"
  | "brace"
  | "drink"
  | "eat"
  | "cast"
  | "dice"
  | "hit-light"
  | "hit-heavy"
  | "stagger"
  | "ko"
  | "getup"
  | "victory"
  | "defeat"
  // Phase 5: the crossbow's own draw, a crit's knockback, the build-up of a focus/rally/charm, a guard
  // that breaks, and the six Fan poses (kabuki mie, engine/content/cosmetics.ts EMOTES "pose-*").
  | "crossbow"
  | "hit-crit"
  | "charge"
  | "guard-break"
  | "mie-glare"
  | "mie-fan"
  | "mie-arms"
  | "mie-point"
  | "mie-stamp"
  | "mie-lion"
  // The cinematic pass: a crit's coiled anticipation (held through TIMELINE_MS.windup, then the
  // swing), and the stance each fighter strikes in the intro before turn 1.
  | "windup"
  | "intro";

// ---- VFX, sound, camera ----------------------------------------------------------------------

export type FxId =
  // base cue by weapon class (from → to)
  | "trail-slash"
  | "trail-heavy"
  | "trail-thrust"
  | "projectile-arrow"
  | "projectile-bolt"
  | "projectile-kunai"
  // outcome on the target
  | "glance"
  | "hit"
  | "crit"
  | "block-full"
  | "block-partial"
  | "mirrored"
  | "smothered"
  | "hexed"
  // perk layers
  | "venom"
  | "chill"
  | "lifesteal"
  | "pierce"
  | "keen-glint"
  | "rally"
  | "regen"
  | "ward"
  | "cleanse"
  | "gilded-trail"
  // others
  | "heal"
  | "poison-tick"
  | "blast"
  | "saved"
  | "ko-ink"
  | "overtime-lantern"
  // The cinematic pass: power gathering on a crit's wind-up (from), sparks and a ground shockwave
  // on a heavy landing (to), the finishing blow's burst (to), and petals drifting on the winner (from).
  | "windup-aura"
  | "impact-sparks"
  | "shockwave"
  | "finisher"
  | "victory-petals"
  | `special:${SpecialId}`
  | `gilded:${GildedPerk}`
  /**
   * A shield card's own look as a blow meets it (`from` the attacker, `to` the guard), cued
   * GUARD_LEAD ms before contact so an energy shield is up when the blow lands (client/three/cardLook.ts).
   */
  | `guard:${GuardSig}`
  /** A mend card's own look as it is drunk or eaten (`from` the one who heals). */
  | `mend:${MendSig}`
  /**
   * A lasting state's pulse on the fighter who carries it (from): short and loopable, re-spawned
   * every STATUS_PULSE_MS by the stage for as long as the status is on (client/three/fx/spec.ts).
   */
  | `status:${FighterStatus}`;

/**
 * A lasting state drawn on a fighter's body until it wears off (engine FighterState.effects, and a
 * waiting rally): poison bubbling green on the poisoned, a hex sigil over the hexed, Iron Vow's
 * plates, the War Horn's red aura, a rally flare, Regen's leaves. Frost has no lasting effect on the
 * body: it shows on the frozen card tiles.
 */
export type FighterStatus = "poison" | "hex" | "oath" | "battle-cry" | "rally" | "regen";

/**
 * How a shield card meets a blow: an energy shield thrown from a gauntlet (aegis), a temple bell's
 * bronze dome (bell), a turtle shell's hex dome (shell), a spun parasol, a fan's gust, thorns, iron
 * sparks, wood splinters, a burst rice sack, a tower slammed into the deck.
 */
export type GuardSig = "aegis" | "bell" | "shell" | "parasol" | "gust" | "thorns" | "iron" | "timber" | "rice" | "slam";
/** How a mend card heals: tea steam, blossoms off a bottle, a meal's warmth, amber, a ribbon, leaves, jade, onsen steam. */
export type MendSig = "tea" | "blossom" | "food" | "amber" | "ribbon" | "leaf" | "jade" | "steam";

export type SoundId =
  | "lock"
  | "reveal"
  | "swing"
  | "hit-metal"
  | "hit-wood"
  | "hit-cloth"
  | "crit"
  | "block"
  | "heal"
  | "drink"
  | "dice"
  | "special"
  | "poison"
  | "ko"
  | "gong"
  | "victory"
  | "defeat"
  // The cinematic pass: a crit's wind-up rush, its slam (sub boom and cymbal), the duel's opening
  // drum call, the knockout's final taiko hit, and the stings under the victory and defeat titles.
  | "whoosh"
  | "crit-cine"
  | "begin"
  | "finish"
  | "victory-sting"
  | "defeat-sting"
  // The pacing pass: both dice clattering down beside their throwers, a lifesteal's drink of
  // health, a status taking hold (poison's hiss, a hex's toll), and the finishing blow's long rush.
  | "dice-land"
  | "lifesteal"
  | "status"
  | "finisher-rush";

export type CameraShot =
  | "wide"
  | "over-near"
  | "over-far"
  | "crit-push"
  | "ko-orbit"
  | "dice"
  | "special"
  // The cinematic pass. crit-windup: a two-shot leaning to the attacker (focus.caster) as they coil.
  // crit-impact: a harder lean to the target (focus.hit), rolled, as the blow lands.
  // finisher: the knockout blow from the ground, slowly circling the one who falls (focus.ko).
  // victory: the winner's hero shot (focus.winner), low, pushing in. intro: a crane from high over
  // the far end down to the wide shot, before turn 1.
  | "crit-windup"
  | "crit-impact"
  | "finisher"
  | "victory"
  | "intro";

/** The big brush titles the HUD slams over the arena. Victory and defeat are the viewer's (near). */
export type TitleId = "begin" | "crit" | "ko" | "victory" | "defeat" | "flawless";

export type NumberTone = "damage" | "crit" | "glance" | "heal" | "block" | "poison";

// ---- cues --------------------------------------------------------------------------------------

/** One timed instruction. `at` is ms from the start of the turn's playback, on the playback clock. */
export type Cue = { at: number } & (
  | { kind: "anim"; side: Side; anim: Anim; prop?: PropClass; card?: string }
  | { kind: "fx"; fx: FxId; from: Side; to?: Side; intensity: 1 | 2 | 3 }
  /** `tag` is a label beside the number, as a crit gets "crit": "twin" for a Gilded twin's second blow. */
  | { kind: "number"; side: Side; value: number; tone: NumberTone; tag?: "twin" }
  | { kind: "hp"; side: Side; hp: number }
  | { kind: "camera"; shot: CameraShot; ms: number }
  /** Freeze the clock for `ms` real time (impact weight). */
  | { kind: "hitstop"; ms: number }
  /** Run the clock at `rate` (0.2-1) for `ms` of playback time. */
  | { kind: "slowmo"; ms: number; rate: number }
  | { kind: "sound"; sound: SoundId }
  /** A plain-English line under the arena ("Kunoichi's Katana crits for 9"). */
  | { kind: "caption"; text: string; ms: number }
  /** Flip a fighter's picked card face up on the HUD. */
  | { kind: "reveal"; side: Side; action: BattleAction }
  /**
   * Throw a die that lands on `face` one tumble (TIMELINE_MS.tumble) later. With `kept`, Loaded Dice
   * marks the die of that face it threw earlier: kept, or set aside.
   */
  | { kind: "dice"; side: Side; face: number; kept?: boolean; read?: DieRead }
  /** A lasting state taking hold (on) or lifting (off) mid-turn; between turns StageProps.statuses rules. */
  | { kind: "status"; side: Side; status: FighterStatus; on: boolean }
  /** A big brush title over the arena for `ms`; `side` is who it is about (the crit's attacker, the winner). */
  | { kind: "title"; title: TitleId; side?: Side; ms: number }
  /** The impact frame: the stage flashes to a two-ink negative for `ms` (real time, under the hit-stop). */
  | { kind: "impact"; ms: number }
  /** A cut scene for `ms`: letterbox bars close in and the HUD's chrome steps aside, then comes back. */
  | { kind: "cinema"; ms: number }
  /** Who won, so the stage can frame them (focus.winner) before any victory shot. */
  | { kind: "winner"; side: Side }
);

/**
 * What a settled die means, in words the HUD writes beside the thrower's side once it lands: a
 * weapon's 6 "Critical", its 1 "Half damage", anything else "Hit"; a Lucky Roll's 4-6 "Lucky" with
 * the damage, its 1-3 "Backfire" with the damage taken. `tone` colors it.
 */
export interface DieRead {
  word: string;
  /** The number the face is worth, if any ("+8" on a Lucky 5, "-8" on a Backfire 2). */
  amount: number | null;
  tone: "good" | "bad" | "plain";
}

export interface CuePlan {
  /** Sorted by `at`. */
  cues: Cue[];
  totalMs: number;
}

export interface DirectorInput {
  beats: TurnBeat[];
  outcome: TurnOutcome;
  /** Fighter ids (as in the beats) for each side. */
  ids: Record<Side, string>;
  /** The hands, so a played slot can be drawn with its prop. */
  hands: Record<Side, Hand>;
  /** Health before the turn, so `hp` cues can count down from it. */
  startHp: Record<Side, number>;
  /** Most health each side can have, so a win from full health can be called flawless. */
  maxHp?: Record<Side, number>;
  reducedMotion?: boolean;
}

/** Implemented by `client/three/director.ts`. Pure and deterministic. */
export type PlanCues = (input: DirectorInput) => CuePlan;

/** Implemented by `client/three/props.ts`: every CardId (and the four always-there moves) to a prop. */
export type PropClassOf = (card: CardId | "strike" | "guard" | "tend" | "gamble") => PropClass;

// ---- playback ------------------------------------------------------------------------------------

/** Implemented by `client/playback.ts` (createPlayback). One per turn being shown. */
export interface Playback {
  readonly plan: CuePlan;
  /** Playback time in ms (0 → plan.totalMs), already bent by hit-stop and slow motion. */
  time(): number;
  /** Current clock rate: 0 during hit-stop, the slow-motion rate, else 1 (or the catch-up rate). */
  rate(): number;
  done(): boolean;
  /** Called for each cue as the clock passes it (and for every past cue on subscribe, flagged late). */
  subscribe(fn: (cue: Cue, late: boolean) => void): () => void;
  onDone(fn: () => void): () => void;
  /** Play the rest at `rate`× (2-4): used when a newer turn is already waiting. */
  hurry(rate: number): void;
  skip(): void;
  /** Advance the clock; called once per animation frame by whoever owns the frame loop. */
  tick(realNowMs: number): void;
}

// ---- 3D stage ------------------------------------------------------------------------------------

export type Quality = "low" | "medium" | "high";
/**
 * One arena per Road province, in Road order (engine/content/road.ts PROVINCES; `client/arenas.ts`
 * ARENAS maps them). Every arena keeps Nihonbashi's play surface (arena.ts deckY, DECK_HALF_WIDTH,
 * the fighters' marks, the dice landing spots), so cameras, dice and fighters never move: only the
 * world around the deck changes.
 */
export type ArenaId = "nihonbashi" | "hakone" | "mishima" | "fuji" | "oi" | "okazaki" | "miya" | "kuwana" | "biwa" | "kyoto";

/** Props of the default export of `client/three/BattleStage.tsx` (lazy-loaded, client only). */
export interface StageProps {
  arena: ArenaId;
  /** Each fighter; `dyes` is as made when absent, and `gear` all starters. */
  fighters: Record<Side, { name: string; wanderer: WandererId; dyes?: DyeSet; gear?: Gear }>;
  /** The turn being shown, or null between turns (fighters idle / ready). */
  playback: Playback | null;
  /** Fighters' idle pose: "ready" while picking, "idle" otherwise, victory/defeat once over. */
  pose: Record<Side, "idle" | "ready" | "victory" | "defeat">;
  quality: Quality;
  reducedMotion: boolean;
  /** The stage hands over its KO Print capture once it can render one, and null when it unmounts. */
  onKoPrintReady?: (capture: CaptureKoPrint | null) => void;
  /**
   * Called once, when the stage first shows its finished scene: drawn, with every model file it asked
   * for in (or failed). Also called when the stage gives way to its painted fallback (no WebGL).
   */
  onReady?: () => void;
  /** The band of the stage the HUD leaves clear; the wide shot fits both fighters inside it. Whole stage when absent. */
  clear?: StageWindow;
  /** Which wide view the player chose; a change swings the camera round to it. "behind" when absent. */
  view?: StageView;
  /**
   * Each fighter's lasting states as of the latest settled turn (client/duelShow.ts statusesFor).
   * The duel screen passes it only between turns. While a turn plays it is absent: the stage keeps
   * the set it had and applies that turn's `status` cues on top, until the next set arrives.
   */
  statuses?: Record<Side, readonly FighterStatus[]>;
  /** The latest Fan pose (an EMOTES id of kind "pose"); each new object strikes it once, between turns only. */
  emote?: StageEmote | null;
}

export interface StageEmote {
  side: Side;
  id: string;
  n: number;
}

/**
 * The two wide views a player can choose between: from behind your shoulder, or side-on like the
 * Reckoning's prints, you on the left and them on the right.
 */
export type StageView = "behind" | "side";

/** A horizontal band of the stage, as fractions of its height from the top (0 the top edge, 1 the bottom). */
export interface StageWindow {
  top: number;
  bottom: number;
}

/**
 * Renders the stage's current frame as a bold poster (saturated color, a clean dark outline, a
 * vignette) with no HUD, at up to 1080 px on the long side. Null if the device cannot (no WebGL).
 */
export type CaptureKoPrint = () => Promise<Blob | null>;

export type WandererId =
  | "ronin"
  | "kunoichi"
  | "shrine-keeper"
  | "sumo"
  | "warrior-monk"
  | "kabuki-star"
  | "pearl-diver"
  | "tanuki";

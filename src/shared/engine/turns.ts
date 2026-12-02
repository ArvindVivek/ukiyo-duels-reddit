// Lifted from ukiyo@27cfd27 (turns.ts); diverges from Ukiyo on purpose (levels, Gilding, online duels).
/**
 * THE RECKONING — one turn at a time.
 *
 * v14 simulated a whole fight from two loadouts and played the recording back.
 * Nobody made a decision and the richest loadout won. This is the replacement:
 * both fighters choose ONE action each turn, simultaneously, and the turn
 * resolves. See docs/REVAMP_V15.md for the design and the arithmetic.
 *
 * Every constant here was fitted by simulation against stated targets, not
 * picked by feel. The one that matters: identical kit is a coin flip (50.2%
 * measured) and the best gear beats the worst about 70% of the time. If a
 * change pushes that past ~75% the market has started deciding the night.
 *
 * PURE and SEEDED, like every engine in this repo: no Date.now(), no
 * Math.random(). The same seed and the same actions replay identically, which
 * is what lets the odds engine simulate a matchup before it is fought.
 */

import type { Rng } from "./rng";
import type { GildedPerk } from "./types";

// ---- the numbers (docs/REVAMP_V15.md §6) -----------------------------------

/**
 * Everyone starts here. v16.1 took it from 24 to 20; v18 put it to 28, because
 * bare hands and every weapon went up with them (see STRIKE_DAMAGE) and a
 * health pool that did not move would have ended a bout in three turns.
 *
 * v20.3 (docs/BALANCE.md part twenty-one): back to TWENTY. The re-fit rests
 * every quick perk weapon longer and gives every guard a perk, so a bout
 * throws less and holds more; at 28 the AI's own hands ran a median of 17
 * turns in real nights and 44% reached the cap. At 20 they run a median of 7
 * (p90 13) and it also took the most lopsided matchups down (pairs of
 * shopped hands past 85/15: 30% at 28, 23% at 20 on the same catalog).
 * 22 and 24 were measured too: longer, and at 22 the four-big-weapon stack
 * came back as the best hand a night's ring can pay for.
 */
export const BASE_HP = 20;

/**
 * THE DEFAULTS (v20.5, the owner after the second real night). Every fighter
 * ALWAYS has Attack 2, Defend 1 and Heal 1, outside the hand: they never
 * rest, never take a slot and are never bought. The Lucky Roll is a default
 * too: once a bout, outside the hand, spent once thrown. The hand's four card
 * slots and two ability slots are all for bought cards.
 *
 * Attack has been 2 since v18 (at 1 the bare mirror could not resolve a fight).
 * The owner first asked for Defend 2 and Heal 2 too, so the three canceled;
 * then settled on Defend 1 and Heal 1, so a default Attack always gets one
 * through and a bare fight still ends (docs/BALANCE.md part twenty-six). The
 * v20.2 bare fallback (Attack, Defend or Heal of 1 when nothing in the hand was
 * ready) is gone: a default is always there.
 */
export const STRIKE_DAMAGE = 2;
/**
 * The default Defend, always available, no cooldown. A guard only ever holds:
 * it takes what it holds off the blow and never damages the attacker (v19.3
 * deleted the riposte; see `landed` in resolveTurn). v20.5: always there, 1.
 */
export const GUARD_VALUE = 1;

/**
 * A weapon roll of 1 glances: HALF lands, rounded down (v16.1). It used to land
 * nothing at all, and a second playtest read that as the game cheating them: a
 * whiff on the big swing they had waited two turns for. Half keeps the variance
 * that stops a gear lead compounding into a certainty, without the zero.
 */
export const GLANCE_ROLL = 1;
/** What a glancing blow keeps of its face, rounded down. */
export const GLANCE_SHARE = 0.5;
export const BITE_ROLL = 6;
/**
 * A roll of 6 bites for this much on top. v16.1 took it to 2 (less swing);
 * v20 put the swing back at five, measured: the Lucky Roll used to be the
 * fight's big reliable hit (0 to 18, for everybody, on top of the base cards)
 * and that variance was what let an underdog win. v20 makes the roll a pure
 * gamble that averages zero and puts the base cards inside the hand, and the
 * best hand then beat a mid one 92% (mid over cheap 97%).
 *
 * v20.1 (four cards and two abilities, every bought card resting): SIX. A
 * crit lands on every weapon alike, so it is worth most to the hand that
 * swings most often, which is the cheaper one; at +5 the stack beat the mid
 * hand 80% and the mid hand took it 20.1% (pin 20-40), at +6 they are 74% and
 * 26%, and armed bouts still run a median of 5-7 turns (docs/BALANCE.md part
 * sixteen).
 */
export const BITE_BONUS = 6;
/**
 * v20.5 (the owner: "the crit should also vary based on weapons, not all +6.
 * A 6 should be more rare; a 2-4 crit is more like it. Keen should also be
 * like a 2-4 crit"): EVERY WEAPON CARRIES ITS OWN CRIT (`KitCard.crit`), what
 * a bite adds on a 6 (a keen edge: a 5 or a 6). Fitted per weapon by the lab
 * (docs/BALANCE.md part twenty-six). `BITE_BONUS` is only the fallback for a
 * kit card built without one (the engine's own tests).
 */
export function critOf(card: { crit?: number }): number {
  return card.crit ?? BITE_BONUS;
}
/** What a swing of `base` lands on `roll` with this card's edge and crit. */
export function blowFor(card: { crit?: number; traits?: readonly KitTrait[] }, base: number, roll: number): number {
  const bitesFrom = hasTrait(card, "keen") ? KEEN_BITE_FROM : BITE_ROLL;
  if (roll === GLANCE_ROLL) return Math.floor(base * GLANCE_SHARE);
  return roll >= bitesFrom ? base + critOf(card) : base;
}

/**
 * The default Heal, always available, no cooldown. v17 gave everybody a THIRD
 * base card: a fighter who bought no mend used to have no answer to chip
 * damage at all, and "do nothing useful" is not a move anybody should be
 * pushed into. v20.5: always there, 1; every bought heal puts back more.
 */
export const TEND_HEAL = 1;

/**
 * THE LUCKY ROLL (v20, the user's rule): an ability, one use a fight, that
 * costs your turn. Roll a die: a 1, 2 or 3 hurts YOU, a 4, 5 or 6 hurts THEM,
 * and the further from the middle the bigger it is.
 *
 *   face   1    2    3    4    5    6
 *   lands  -12  -8   -4   +4   +8   +12     (minus: on you, plus: on them)
 *
 * Higher is always better, which is what lets the Loaded Dice ("rolls twice,
 * keeps the better") mean something a room can read off the TV. The average
 * is exactly zero, so it is a real gamble: worth throwing when you are behind
 * and need the swing, a bad idea when you are ahead. No guard stops it either
 * way, since it is a roll of the dice and not a blow.
 */
export const LUCKY_DIE_FACES = 6;
/** What each face lands, by face (index 0 is a 1). Negative lands on the roller. */
export const LUCKY_DIE_TABLE: readonly number[] = [-12, -8, -4, 4, 8, 12];
/** The highest face that backfires on the roller. */
export const LUCKY_DIE_BACKFIRE_TO = 3;

/** Signed: what a face lands (negative = on the roller). */
export function luckyFace(roll: number): number {
  return LUCKY_DIE_TABLE[Math.max(1, Math.min(LUCKY_DIE_FACES, Math.trunc(roll))) - 1] ?? 0;
}
/** Does this face hurt the one who rolled it? */
export function luckyBackfires(roll: number): boolean {
  return roll <= LUCKY_DIE_BACKFIRE_TO;
}
/** One use, never rests. Kept as a name because surfaces read it. */
export const LUCKY_DIE_COOLDOWN = 0;

/**
 * A fight cannot run forever; at the cap the healthier fighter takes it.
 * v20.1: 20 (was 30), the user's "fights must not run long". Every armed
 * matchup is over by turn 12 nine times in ten; what reached the cap was the
 * bare mirror, two bare Attacks of 2 with no roll falling together around
 * turn 14 and going round overtime, one bout in nine running to 30
 * (docs/BALANCE.md part sixteen).
 */
export const MAX_TURNS = 20;

/**
 * OVERTIME (v19.2 §9.1). A turn that leaves BOTH fighters at 0 knocks nobody
 * out: both get back up on this share of their health, rounded up, and the
 * bout goes on. The user's rule, replacing v15's "the healthier one stays up
 * on 1", which handed a bout to whoever happened to enter the turn ahead.
 */
export const OVERTIME_SHARE = 0.5;

/** What a fighter gets back up on in overtime: half their health, rounded up. */
export function overtimeHp(f: Pick<FighterState, "maxHp">): number {
  return Math.ceil(f.maxHp * OVERTIME_SHARE);
}

/** Poison ticks this much at the end of each of its turns. */
export const POISON_PER_TURN = 1;


/**
 * War Horn: this much on every hit for the rest of the fight. v16.1 took it
 * from 2 to 1: once a glance stopped being a whiff the bonus landed on EVERY
 * roll, and the horn alone measured +27 points and a 91% best kit.
 */
export const BATTLE_CRY_BONUS = 1;
/**
 * Firecracker: this much, right now, and no guard stops it (a Smoke Bomb
 * does). v20.3: 5, was 3, which measured 1.4 points as the marginal card at 3
 * coins, about a tenth of what a coin buys elsewhere (docs/BALANCE.md part
 * eighteen).
 */
export const FIRECRACKER_DAMAGE = 5;
/**
 * Ox Charm (v20.5, a PASSIVE): you start the fight with this much more health,
 * and it is yours the whole fight. It used to heal 4 right now, before the
 * blows, which cost a turn to do what a 2-coin heal card does; the owner: "4
 * heal as a one-time ability is a normal amount of heal for other items".
 * Measured in docs/BALANCE.md part twenty-six.
 */
export const OX_HEALTH = 5;
/**
 * Frost Fan (v20.5, the owner: "might be interesting if it locked up all of
 * their cards for one turn (attacks, shields and heals), forcing them to use
 * abilities or basic moves"): EVERY bought card in their hand is FROZEN for
 * this many of their turns, starting with their next one (their move on the
 * turn the fan is played still happens: both chose at once). A frozen card
 * cannot be played, and its wait does not count down under the ice, so that
 * turn they have the three default moves and their abilities. The fan is a
 * weapon too: playing it is also your Attack that turn. Measured, a freeze
 * that cost the whole turn and let the waits run bought nothing; the Attack
 * and the stopped clock are what make it worth a slot. Focus Herb
 * still plays a frozen card (it plays your longest-resting card, frozen or
 * not); Whetstone needs a READY weapon, so it sharpens the Attack instead;
 * Second Wind clears waits but not the ice. It used to add 2 to every weapon's
 * wait, which the owner called weak (docs/BALANCE.md part twenty-six).
 */
export const FROST_TURNS = 1;

/**
 * Smoke Bomb (v20.5, the owner: "so weak no one runs it ... it makes you
 * dodge that turn's attack AND gives some kind of bonus, -1 cooldown or
 * something"): every attack on you this turn misses, AND every resting card in
 * your hand comes this many turns closer to ready.
 */
export const SMOKE_READY = 2;
/**
 * Hex Doll: their hits land for this much less, for HEX_TURNS turns (this
 * one and the next). v20.3: 3, was 2 (1.7 points at 3 coins).
 */
export const HEX_REDUCTION = 3;
export const HEX_TURNS = 2;
/** A keen edge bites from this roll up (a plain one only on BITE_ROLL). */
export const KEEN_BITE_FROM = 5;
/**
 * Whetstone (v20.3): the swing it throws NOW lands for this much more.
 * v20.4 (docs/BALANCE.md part twenty-three): it swings your biggest READY
 * weapon. Swinging a resting one was a free extra swing of your biggest card
 * on top of the 3, and that tempo was most of what it bought (15.3 points as
 * the marginal card, the most decisive card in one hand at 25.8, in a third of
 * the strongest tenth of hands).
 *
 * v20.5 (the owner: "as a one-time ability it's pretty weak"): FOUR, and the
 * card now says that the weapon it swings then rests its own turns.
 */
export const WHETSTONE_BONUS = 4;
/** Second Wind (v20.3): what it heals at the end of the turn it is played. */
export const SECOND_WIND_HEAL = 3;
/**
 * Poison Vial: how many turns it ticks, counting the turn it is thrown.
 * v20.3: 5, was 3 (0.9 points at 3 coins: three ticks of 1 in a 28-health
 * bout bought almost nothing).
 */
export const POISON_TURNS = 5;

// ---- what a fighter brings -------------------------------------------------

export type SpecialId =
  /**
   * THE DEFAULT. Every fighter has it, nobody buys it, and it is the only
   * ability that is not an item — see LUCKY_DIE_COOLDOWN above.
   */
  | "gamble"
  // v20.3: EVERY ABILITY ACTS ON THE TURN IT IS PLAYED (the user: "abilities
  // should ideally mostly take place in the turn itself"). Only the ones whose
  // lasting part IS the point last: poison, armor, the War Horn, the Hex
  // Doll's two turns, the frozen weapons, and the Lucky Charm's insurance.
  | "whetstone" // swing your best READY weapon NOW for WHETSTONE_BONUS more (v20.4: never a resting one)
  | "second-wind" // every wait is over NOW, and you heal SECOND_WIND_HEAL
  | "focus" // your longest-resting card plays NOW
  | "smoke" // every attack on you THIS turn misses, and your resting cards come SMOKE_READY closer
  | "iron-will" // PASSIVE (v20.5): the first hit that would finish you leaves you on 1, then it burns
  | "battle-cry" // +BATTLE_CRY_BONUS damage for the rest of the fight
  | "oath" // armor: every blow that hits you lands for OATH_ARMOR less, for OATH_TURNS
  | "poison" // they lose 1 at the end of this turn and the next POISON_TURNS - 1
  | "loaded-die" // a Lucky Roll NOW, rolled twice, keeping the better
  | "mirror" // every hit on you THIS turn goes back at them, and you take none of it
  | "firecracker" // FIRECRACKER_DAMAGE right now, straight through any guard
  | "ox" // PASSIVE (v20.5): you start the fight with OX_HEALTH more health
  | "frost" // every bought card they carry is frozen on their next FROST_TURNS turns
  | "hex"; // their hits land for HEX_REDUCTION less, this turn and the next

/**
 * PASSIVE ABILITIES (v20.5). Held in an ability slot, never played: they work
 * by themselves and never cost a turn. The Lucky Charm (the owner: "it requires
 * a turn to get a turn. Should be auto-activated when you're about to die")
 * saves you on 1 from the first hit that would finish you, then burns; the Ox
 * Charm is more health for the whole fight. A passive is never a legal move.
 */
export const PASSIVE_SPECIALS: readonly SpecialId[] = ["iron-will", "ox"];
export function isPassive(id: SpecialId | undefined | null): boolean {
  return id != null && PASSIVE_SPECIALS.includes(id);
}

/**
 * What makes two items with the same numbers play differently (v16). A trait
 * rides on the item it belongs to: pierce, drain and keen on a weapon,
 * cleanse on a mend or a Gilded ability. Anywhere else it is simply ignored. (Shields carried
 * thorns until v19.3, which made a guard hurt the attacker; a guard now only
 * holds.)
 */
export type KitTrait =
  | { t: "pierce"; n: number } // ignores n of their guard
  | { t: "drain"; n: number } // heals you n when the swing deals damage
  | { t: "keen" } // bites on a 5 as well as a 6
  | { t: "cleanse" } // mending also clears poison on you
  // v20 perks, so attack, defend and heal cards play differently too:
  | { t: "venom"; n: number } // weapon: a hit that lands poisons them for n turns
  | { t: "chill" } // weapon: a hit that lands makes every weapon they carry wait 1 more turn
  // shield: when it STOPS a blow (v20.4), your next hit lands n more. It never
  // stacks: a second rally replaces the first. (v20.3's "brace", a guard that
  // also healed, is retired: it was the perk that stalled bouts to the cap.)
  | { t: "rally"; n: number }
  | { t: "regen"; n: number } // mend: also heals 1 at the end of each of the next n turns
  | { t: "ward"; n: number } // mend (or an ability): also holds off n of a blow this turn
  // Ukiyo Duels: Gilded-only perks (engine/types.ts GildedPerk has the rules).
  | { t: "thorns"; n: number }
  | { t: "flow" }
  | { t: "echo"; n: number }
  | { t: "sunder" }
  | { t: "twin"; n: number }
  | { t: "toll"; n: number }
  | { t: "surge"; n: number };

/** Does the card carry a trait of this type? */
export function hasTrait(card: { traits?: readonly KitTrait[] }, t: KitTrait["t"]): boolean {
  return card.traits?.some((x) => x.t === t) ?? false;
}
/** The summed `n` of every trait of this type on the card (0 when it has none). */
export function traitN(card: { traits?: readonly KitTrait[] }, t: KitTrait["t"]): number {
  let n = 0;
  for (const x of card.traits ?? []) if (x.t === t && "n" in x) n += x.n;
  return n;
}
/**
 * One trait per type: two of the same type with an `n` merge by summing it (a
 * level step that raises Pierce 1 by 1 is Pierce 2), and a repeated flag (keen,
 * sunder) is kept once. First-seen order is kept, so the same list always
 * merges to the same card.
 */
export function mergeTraits(list: readonly KitTrait[]): KitTrait[] {
  const out: KitTrait[] = [];
  for (const x of list) {
    const i = out.findIndex((y) => y.t === x.t);
    const prev = out[i];
    if (i < 0 || !prev) out.push({ ...x });
    else if ("n" in x && "n" in prev) out[i] = { ...prev, n: prev.n + x.n } as KitTrait;
  }
  return out;
}

/**
 * Lasting effects that come from a PERK rather than an ability (v20). They
 * ride on a fighter the same way an ability's effect does.
 */
export type PerkEffectId = "rally" | "regen";
export type EffectId = SpecialId | PerkEffectId;
/** How much a rally adds to the next hit, and how much regen puts back a turn. */
export const REGEN_PER_TURN = 1;
/** Chill: how many more turns each of their weapons waits. */
export const CHILL_TURNS = 1;

/**
 * v19.3: ONE CARD SHAPE. A fighter carries up to four bought cards in four
 * free slots, any kind in any slot. `kind` is the item's kind marker
 * (weapon / shield / mend / special); `value` is what a weapon hits for, a
 * shield holds or a mend heals; on a special it is the ability's magnitude
 * (Ukiyo Duels: ABILITY_MAGNITUDE in engine/types.ts, ABILITY_BASE at Level 1).
 * `effect` is set on a special only. The engine never sees a price.
 * `traits` is always present and may be empty (one entry per type: `mergeTraits`).
 */
export interface KitCard {
  id: string;
  name: string;
  kind: "weapon" | "shield" | "mend" | "special";
  value: number;
  cooldown: number;
  traits: KitTrait[];
  effect?: SpecialId;
  /** v20.5: a weapon's own crit, what a bite adds (`critOf`). */
  crit?: number;
}

/**
 * The battle's own view of what someone carries. `cards[i]` is loadout slot
 * i, null when that slot is empty (always LOADOUT_SLOTS long when it comes
 * from `toBattleKit`; the engine also accepts a shorter list).
 */
export interface BattleKit {
  cards: (KitCard | null)[];
  /**
   * v20 put the base cards in the hand; v20.5 took Attack, Defend and Heal
   * back OUT (they are the default moves, always there), and then the Lucky
   * Roll too (the owner: a default, once a bout, taking no ability slot), so
   * `toBattleKit` always lists "gamble". Only "gamble" is read here: a kit
   * without it (the engine's own tests, a lab measuring the Roll's worth)
   * cannot throw one. Undefined means it is carried. A "strike", "guard" or
   * "tend" in an old list is ignored.
   */
  base?: BaseAction[];
  /** Ukiyo Duels: extra max health from the player's level (engine/content/fighter.ts). Absent reads as 0. */
  hp?: number;
}

/** The base cards, by the action they play. */
export const BASE_ACTIONS = ["strike", "guard", "tend", "gamble"] as const;
export type BaseAction = (typeof BASE_ACTIONS)[number];

export function emptyKit(): BattleKit {
  return { cards: [null, null, null, null] };
}

/** Which base cards this kit carries (all four for a pre-v20 kit). */
export function baseOf(kit: BattleKit): readonly BaseAction[] {
  return kit.base ?? BASE_ACTIONS;
}

// ---- actions ---------------------------------------------------------------

/**
 * THE HAND (v18, v19.3). ONE ROW, pick exactly one:
 *
 *   Attack, Defend, Heal         base cards, always there, never rest
 *   gamble                       the Lucky Roll, ONE USE, costs your turn
 *   four free slots              what you bought, any kind in any slot:
 *     weapon / shield / mend     reusable, each on its own wait
 *     ability                    ONE USE, costs your turn
 *
 * v17 let an ability ride ALONGSIDE a move for free, which made it a bonus
 * rather than a decision — you played it the moment it was worth anything,
 * because it cost you nothing to. v18 makes it the turn's action, so carrying
 * a trick is a question of WHEN, once, and the answer is never obvious. The
 * "rides along" concept, `SPECIAL_PAIRS` and `pairsWith` are gone with it.
 *
 * v19.3: a bought card is played as `{ kind: "card", slot }`, and what it
 * does is read off the card's own kind. Two weapons are two cards with two
 * waits; two abilities are two one-shots.
 */
export const ACTION_KINDS = [
  "strike",
  "guard",
  "tend",
  /** The Lucky Roll everybody carries. One use, and it is your turn. */
  "gamble",
  /** v19.3: one of your four bought cards, named by `BattleAction.slot`. */
  "card",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

/**
 * What you do this turn: ONE card, and that is the whole of it.
 *
 * v17 carried an optional `special` that rode along with the move for free.
 * v18 deleted it: an ability is a card you PICK, so it costs the turn like
 * everything else, and there is no pair to validate.
 */
export interface BattleAction {
  kind: ActionKind;
  /** v19.3: which of the four slots, when `kind` is "card". */
  slot?: number;
}

export const STRIKE: BattleAction = { kind: "strike" };
export const GUARD: BattleAction = { kind: "guard" };
export const TEND: BattleAction = { kind: "tend" };
export const GAMBLE: BattleAction = { kind: "gamble" };

/** The ability every fighter carries, bought by nobody. */
export const DEFAULT_ABILITY: SpecialId = "gamble";

// ---- state -----------------------------------------------------------------

export interface LastingEffect {
  /** Which special (or v20 perk) put it there, so the TV can name it. */
  from: EffectId;
  /** Turns left; a value of -1 lasts the whole fight. */
  turns: number;
  /**
   * Ukiyo Duels: the magnitude it was cast at (a levelled War Horn, Iron Vow or
   * Hex Doll). Missing reads as the Level 1 constant.
   */
  n?: number;
}

export interface FighterState {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  kit: BattleKit;
  /**
   * Turns remaining before each BOUGHT card can be used again (0 = ready),
   * by slot (v19.3: `cooldowns[i]` is slot i).
   * The three base cards never rest and abilities do not rest at all — they
   * burn — so neither is in here.
   */
  cooldowns: number[];
  /**
   * Abilities already burnt this fight, by effect. One use each (v18). Every
   * ability in the catalog has its own effect, so the effect names the card.
   */
  spent: SpecialId[];
  /** Buffs and curses currently riding on this fighter. */
  effects: LastingEffect[];
  /** v20: what a rallying shield adds to the next hit (0 when none is waiting). */
  rally?: number;
  /**
   * v20.5: every point of damage this fighter has dealt the other this bout
   * (blows that got through, the Lucky Roll's hit, a Firecracker, a mirrored
   * hit, poison they put on). The turn cap's second tiebreak. Optional so a
   * fight state saved before it still reads (it counts from 0 then).
   */
  dealt?: number;
}

/** What a fighter starts on: BASE_HP, the player level's health, and the Ox Charm's on top (v20.5). */
export function startingHp(kit: BattleKit): number {
  const ox = kit.cards.find((c) => c?.kind === "special" && c.effect === "ox");
  return BASE_HP + Math.max(0, Math.trunc(kit.hp ?? 0)) + (ox ? ox.value : 0);
}

export function newFighter(id: string, name: string, kit: BattleKit): FighterState {
  const hp = startingHp(kit);
  const f: FighterState = {
    id,
    name,
    hp,
    maxHp: hp,
    kit,
    cooldowns: kit.cards.map(() => 0),
    spent: [],
    effects: [],
    dealt: 0,
  };
  // Gilded: a surging Ox Charm starts the fight with a rally waiting (no event: no turn has run).
  const ox = kit.cards.find((c) => c?.kind === "special" && c.effect === "ox");
  const surge = ox ? traitN(ox, "surge") : 0;
  if (surge > 0) setRally(f, surge);
  return f;
}

/**
 * Every move this fighter may make right now. v20.5: THE THREE DEFAULT MOVES
 * ARE ALWAYS THERE (Attack 2, Defend 1, Heal 1, outside the hand), so a
 * fighter is never looking at a screen with nothing on it and there is no bare
 * fallback any more. Then the Lucky Roll while it is unthrown (a default too), then
 * one entry per bought card that is ready (v19.3); a passive ability is never
 * a move (it works by itself).
 */
export function legalActions(f: FighterState): BattleAction[] {
  const out: BattleAction[] = [STRIKE, GUARD, TEND];
  if (baseOf(f.kit).includes("gamble") && !f.spent.includes(DEFAULT_ABILITY)) out.push(GAMBLE);
  f.kit.cards.forEach((_, slot) => {
    if (cardReady(f, slot)) out.push({ kind: "card", slot });
  });
  return out;
}

/** Is this one of the three default moves (Attack, Defend, Heal; v20.5)? */
export function isDefaultMove(a: BattleAction): boolean {
  return a.kind === "strike" || a.kind === "guard" || a.kind === "tend";
}

/** What this fighter's Attack hits for: the default 2 plus their bonuses (a rally, the War Horn). */
export function strikeDamage(f: FighterState): number {
  return STRIKE_DAMAGE + damageBonus(f);
}

/** The bought card in `slot`, or null for an empty or out-of-range slot. */
export function cardAt(f: FighterState, slot: number | undefined): KitCard | null {
  if (slot === undefined || !Number.isInteger(slot)) return null;
  return f.kit.cards[slot] ?? null;
}

/**
 * Can the card in `slot` be played this turn? A weapon, shield or mend rests
 * on its own slot's wait; an ability never rests, it burns, so it is ready
 * until its effect has been spent.
 */
export function cardReady(f: FighterState, slot: number): boolean {
  const card = cardAt(f, slot);
  if (!card) return false;
  if (card.kind === "special") {
    return card.effect !== undefined && !isPassive(card.effect) && !f.spent.includes(card.effect);
  }
  // v20.5: a Frost Fan's ice locks every bought card for its turn.
  if (hasEffect(f, "frost")) return false;
  return (f.cooldowns[slot] ?? 0) === 0;
}

/**
 * The magnitude this fighter's `id` ability plays at: its card's value
 * (ABILITY_MAGNITUDE), or the Level 1 number when no card carries it (the
 * Lucky Roll, or a kit without one).
 */
export function abilityValue(f: FighterState, id: SpecialId): number {
  const card = f.kit.cards.find((c) => c?.kind === "special" && c.effect === id);
  return card ? card.value : ABILITY_BASE[id];
}

/** Does this fighter still hold an unburnt passive `id` (v20.5)? */
export function holdsPassive(f: FighterState, id: SpecialId): boolean {
  return !f.spent.includes(id) && f.kit.cards.some((c) => c?.kind === "special" && c.effect === id);
}

/** Every ability this fighter could still PLAY, the Lucky Roll last (passives are never played). */
export function availableSpecials(f: FighterState): SpecialId[] {
  const out: SpecialId[] = [];
  for (const card of f.kit.cards) {
    const id = card?.kind === "special" ? card.effect : undefined;
    if (id && !isPassive(id) && !f.spent.includes(id) && !out.includes(id)) out.push(id);
  }
  if (baseOf(f.kit).includes("gamble") && !f.spent.includes(DEFAULT_ABILITY)) out.push(DEFAULT_ABILITY);
  return out;
}

/** Which ability a move plays, if it plays one at all (and it is unspent). */
export function abilityOf(f: FighterState, a: BattleAction): SpecialId | null {
  if (a.kind === "gamble") {
    return f.spent.includes(DEFAULT_ABILITY) || !baseOf(f.kit).includes("gamble") ? null : DEFAULT_ABILITY;
  }
  if (a.kind !== "card") return null;
  const card = cardAt(f, a.slot);
  const id = card?.kind === "special" ? card.effect : undefined;
  return id && !isPassive(id) && !f.spent.includes(id) ? id : null;
}

export function isLegal(f: FighterState, a: BattleAction): boolean {
  return legalActions(f).some((x) => x.kind === a.kind && (a.kind !== "card" || x.slot === a.slot));
}

// ---- what happened, in enough detail to animate ----------------------------

/**
 * The turn's story, beat by beat. These are deliberately SPECIFIC — "the axe
 * glanced off", "smoke swallowed the swing", "the die came up one and it went
 * wrong" — because the TV animates each one differently. A generic
 * `{ damage: n }` would collapse every item in the game into the same lunge.
 */
export type BattleEvent =
  // What each fighter CHOSE, written first for both. Everything below is what
  // the choice caused, and a surface that read the card back off those used to
  // guess wrong: a free shield and a plain Defend leave the same trace.
  | { kind: "played"; by: string; action: ActionKind; slot?: number }
  | { kind: "swing"; by: string; weapon: string; roll: number; outcome: "glance" | "hit" | "bite"; damage: number }
  | { kind: "strike"; by: string; damage: number }
  // The Lucky Roll (v20): `add` is what landed on the other fighter, `self`
  // what came back on the roller (a 1, 2 or 3). One of the two is always 0.
  // Loaded Dice (v20.4) also carry BOTH faces in the order thrown and the
  // index of the one kept (`roll` is always that one), so the TV can show the
  // two dice and which one counted. Optional: a plain Lucky Roll has neither,
  // and telemetry from before them still reads.
  | {
      kind: "luck";
      by: string;
      roll: number;
      add: number;
      self: number;
      rolls?: [number, number];
      kept?: 0 | 1;
    }
  // A guard stopped the blow dead: `stopped` is the blow, and nobody lost anything.
  | { kind: "guarded"; by: string; stopped: number }
  | { kind: "soaked"; by: string; guard: number; through: number }
  | { kind: "mend"; by: string; amount: number }
  | { kind: "special"; by: string; effect: SpecialId; note: string }
  | { kind: "smothered"; by: string; target: string }
  | { kind: "poison"; on: string; damage: number }
  | { kind: "reflect"; by: string; damage: number }
  // v16: a Firecracker going off. `by` threw it; the OTHER fighter takes `damage`.
  | { kind: "blast"; by: string; damage: number }
  | { kind: "saved"; by: string }
  // Ukiyo Duels: a Gilded perk fired (engine/types.ts GildedPerk).
  | { kind: "perk"; by: string; perk: GildedPerk; amount?: number; target?: string; slot?: number }
  // v19.2: both fell on the same turn, so both got back up on half health.
  | { kind: "overtime" }
  // v20.5: how a bout that did not end on a plain knockout was decided, with
  // the numbers compared. Written on the bout's last turn, before "down".
  | ({ kind: "decided" } & BoutDecision)
  | { kind: "down"; who: string };

/** Did this turn send the bout to overtime? For a surface reading `TurnView.events`. */
export function wentToOvertime(events: readonly BattleEvent[]): boolean {
  return events.some((e) => e.kind === "overtime");
}

/**
 * v20.5 (the owner: full transparency at the turn cap): why a bout ended the
 * way it did. "ko": one fighter fell. "double-ko": both fell on the LAST
 * turn, settled by the health each had at the START of that turn, then by
 * total damage dealt in the bout, then a seeded coin flip (`tiebreak` says
 * which). "cap-health" / "cap-damage" / "cap-coin": both stood after
 * MAX_TURNS, settled by health left, then total damage dealt, then the coin.
 */
export type DecidedBy = "ko" | "double-ko" | "cap-health" | "cap-damage" | "cap-coin";
export interface BoutDecision {
  decidedBy: DecidedBy;
  /** For a double knockout: which comparison settled it. */
  tiebreak?: "health" | "damage" | "coin";
  winner: string;
  loser: string;
  /** The health compared (at the cap: left; on a double knockout: at the start of the turn). */
  health: Record<string, number>;
  /** Total damage each fighter dealt the other this bout. */
  dealt: Record<string, number>;
}

/** Health, then damage dealt, then a seeded coin: the cap's order (v20.5). */
function settleBy(
  a: FighterState,
  b: FighterState,
  health: [number, number],
  rng: Rng,
): { winner: FighterState; by: "health" | "damage" | "coin" } {
  if (health[0] !== health[1]) return { winner: health[0] > health[1] ? a : b, by: "health" };
  const da = a.dealt ?? 0;
  const db = b.dealt ?? 0;
  if (da !== db) return { winner: da > db ? a : b, by: "damage" };
  return { winner: rng() < 0.5 ? a : b, by: "coin" };
}

export interface TurnOutcome {
  turn: number;
  events: BattleEvent[];
  hp: Record<string, number>;
  over: boolean;
  /** Set once the fight is decided. */
  winnerId?: string;
  /** v20.5: set once the fight is decided, with the reason and the numbers. */
  decided?: BoutDecision;
}

// ---- helpers ---------------------------------------------------------------

export function hasEffect(f: FighterState, id: EffectId): boolean {
  return f.effects.some((e) => e.from === id);
}
function addEffect(f: FighterState, from: EffectId, turns: number, n?: number): void {
  f.effects.push(n === undefined ? { from, turns } : { from, turns, n });
}
/** The strongest magnitude among this fighter's `id` effects (`base` for one cast without one), or 0. */
export function effectN(f: FighterState, id: EffectId, base: number): number {
  let n = 0;
  for (const e of f.effects) if (e.from === id) n = Math.max(n, e.n ?? base);
  return n;
}
/** Put an effect on for at least `turns` (never shortens one already running). */
function refreshEffect(f: FighterState, from: EffectId, turns: number): void {
  const cur = f.effects.find((e) => e.from === from);
  if (cur) cur.turns = cur.turns < 0 ? cur.turns : Math.max(cur.turns, turns);
  else addEffect(f, from, turns);
}
function dropEffect(f: FighterState, id: EffectId): void {
  const i = f.effects.findIndex((e) => e.from === id);
  if (i >= 0) f.effects.splice(i, 1);
}
/** A rally for the next hit. It never stacks: a new one REPLACES one still waiting. */
function setRally(f: FighterState, n: number): void {
  f.rally = n;
  dropEffect(f, "rally");
  addEffect(f, "rally", -1);
}

/** Lasting damage bonus already riding on this fighter (the War Horn, a rally). */
function damageBonus(f: FighterState): number {
  let b = 0;
  b += effectN(f, "battle-cry", BATTLE_CRY_BONUS);
  b += f.rally ?? 0;
  return b;
}

/**
 * IRON VOW IS ARMOR (v19.3). It was "+2 on every guard", which only paid on
 * the turns you defend; once a guard stopped hitting back, defending rarely
 * beat attacking and the vow measured as a turn thrown away. Armor works
 * whatever you play: every blow that reaches you lands for this much less,
 * on top of any guard, for OATH_TURNS. It does not stop a Firecracker or
 * poison (they are not blows).
 *
 * v20.3: 2 for 3 turns, was 1 for 4 (0.8 points at 3 coins). 2 for 4 made
 * the hands that carried it run to the turn cap.
 */
export const OATH_ARMOR = 2;
/** How long the armor lasts, counting the turn it is cast. */
export const OATH_TURNS = 3;
function armorOf(f: FighterState): number {
  return effectN(f, "oath", OATH_ARMOR);
}

/**
 * FOCUS HERB's card (v20.3): the bought card in the four card slots with the
 * LONGEST wait. A tie goes to the lowest slot, so the same hand always plays
 * the same card. Null when the hand holds no bought card at all.
 */
export function focusSlot(f: FighterState): number | null {
  let best: number | null = null;
  f.kit.cards.forEach((card, i) => {
    if (!card || card.kind === "special") return;
    if (best === null || (f.cooldowns[i] ?? 0) > (f.cooldowns[best] ?? 0)) best = i;
  });
  return best;
}

/**
 * WHETSTONE's weapon: the biggest READY weapon card in the hand (a tie goes to
 * the lowest slot). Null when no weapon card is ready, when the whetstone
 * sharpens the base Attack instead. v20.3 took the biggest weapon resting or
 * not; v20.4 (docs/BALANCE.md part twenty-three) takes only a ready one.
 */
export function whetstoneSlot(f: FighterState): number | null {
  // v20.5: a frozen weapon is not ready (Frost Fan), so the Attack is sharpened.
  if (hasEffect(f, "frost")) return null;
  let best: number | null = null;
  f.kit.cards.forEach((card, i) => {
    if (card?.kind !== "weapon") return;
    if ((f.cooldowns[i] ?? 0) > 0) return;
    if (best === null || card.value > (f.kit.cards[best]?.value ?? 0)) best = i;
  });
  return best;
}

interface Intent {
  /** Damage aimed at the other fighter before their defence. */
  raw: number;
  /** Ignores their defence entirely. */
  piercing: boolean;
  /** Damage this fighter does to themselves (a Lucky Roll of 1, 2 or 3). */
  selfDamage: number;
  /** Healing to apply at END of turn. */
  heal: number;
  /** Mending with a cleansing item: poison on you is cleared as it heals. */
  cleanse: boolean;
  /** Guard this swing ignores (a piercing weapon). */
  pierce: number;
  /** What a swing that deals damage heals its owner for, at END of turn. */
  drain: number;
  /** Firecracker: lands with the blows, and no guard stops it. */
  blast: number;
  /** Frost Fan: freeze every bought card the other fighter holds for this many turns, once waits are set. */
  frost: number;
  /** v20 venom: turns of poison a swing that deals damage puts on them. */
  venom: number;
  /** v20 chill: a swing that deals damage pushes their weapons back a turn. */
  chill: boolean;
  /** v20 rally: the next hit after this turn lands this much more, if this turn's guard stops a blow (v20.4). */
  rally: number;
  /** v20 regen: turns of 1-a-turn healing to start at the end of this turn. */
  regen: number;
  /**
   * What this fighter holds up this turn: the Defend, a shield, a warding
   * mend. Only holding defends; you cannot swing and hold.
   */
  guard: number;
  /**
   * v20.3: the card slot whose wait starts this turn although the card played
   * was an ability (Whetstone swings a weapon, Focus Herb plays a card).
   */
  restSlot?: number;
  /** Did this fighter swing (spending a waiting rally)? */
  swung: boolean;
  // Ukiyo Duels: the Gilded perks (engine/types.ts GildedPerk).
  /** Thorns: what an attacker takes each time this turn's guard holds part of a blow. */
  thorns: number;
  /** Toll: turns added to the attacker's played card when this turn's guard blocks it whole. */
  toll: number;
  /** Flow: turns a crit takes off the swinging card's rest (never below 1). */
  restCut: number;
  /** Echo: the rally a crit leaves for the next hit. */
  echo: number;
  /** Sunder: this swing critted, so it ignores their guard (armor still counts). */
  sunder: boolean;
  /** Twin: the second blow, already rolled (0 when it glanced to nothing or was smothered). */
  twin: number;
  /** Did the swing carry a twin at all (so its event is written even at 0)? */
  twinned: boolean;
  /** Surge: the rally an ability leaves for the next hit. */
  surge: number;
  events: BattleEvent[];
}

function emptyIntent(): Intent {
  return {
    raw: 0,
    piercing: false,
    selfDamage: 0,
    heal: 0,
    cleanse: false,
    pierce: 0,
    drain: 0,
    blast: 0,
    frost: 0,
    venom: 0,
    chill: false,
    rally: 0,
    regen: 0,
    guard: 0,
    swung: false,
    thorns: 0,
    toll: 0,
    restCut: 0,
    echo: 0,
    sunder: false,
    twin: 0,
    twinned: false,
    surge: 0,
    events: [],
  };
}

/**
 * Play one bought weapon, shield or mend into the intent. `extra` is added to
 * what the card does (a Whetstone's bonus on the swing, a levelled Focus
 * Herb's on whatever it plays). Shared by a card played from the hand and a
 * card an ability plays (Whetstone, Focus Herb), so a card does the same
 * thing whoever plays it.
 */
function playCard(f: FighterState, card: KitCard, it: Intent, rng: Rng, smothered: boolean, extra = 0): void {
  switch (card.kind) {
    case "weapon": {
      it.swung = true;
      const roll = 1 + Math.floor(rng() * 6);
      const base = card.value + damageBonus(f) + extra;
      const bitesFrom = hasTrait(card, "keen") ? KEEN_BITE_FROM : BITE_ROLL;
      const outcome = roll === GLANCE_ROLL ? "glance" : roll >= bitesFrom ? "bite" : "hit";
      let dmg =
        outcome === "glance" ? Math.floor(base * GLANCE_SHARE) : outcome === "bite" ? base + critOf(card) : base;
      if (smothered) dmg = 0;
      it.pierce = traitN(card, "pierce");
      it.drain = traitN(card, "drain");
      it.venom = traitN(card, "venom");
      it.chill = hasTrait(card, "chill");
      it.raw = dmg;
      it.events.push({ kind: "swing", by: f.id, weapon: card.id, roll, outcome, damage: dmg });
      // Gilded perks that ride on a crit: a bite that was not smothered.
      if (outcome === "bite" && !smothered) {
        if (hasTrait(card, "flow")) it.restCut = 1;
        it.echo = traitN(card, "echo");
        it.sunder = hasTrait(card, "sunder");
      }
      // Twin: a second blow of n on its own roll, after the first (so a card
      // without it draws exactly what it always did). A 1 glances to half; it
      // never crits and takes no bonus.
      const twin = traitN(card, "twin");
      if (twin > 0) {
        const second = 1 + Math.floor(rng() * 6);
        it.twinned = true;
        it.twin = smothered ? 0 : second === GLANCE_ROLL ? Math.floor(twin * GLANCE_SHARE) : twin;
      }
      break;
    }
    case "mend": {
      it.heal += card.value + extra;
      it.cleanse = hasTrait(card, "cleanse");
      const regen = traitN(card, "regen");
      if (regen > 0) it.regen = regen;
      // v20: a warding mend holds a little off while it heals.
      const ward = traitN(card, "ward");
      if (ward > 0) it.guard = Math.max(it.guard, ward);
      break;
    }
    case "shield": {
      // A guard only holds, and never hits back. A rallying one sets up your
      // next hit (v20), but only if it stops a blow this turn (v20.4: read in
      // resolveTurn once the blows have landed).
      it.guard = Math.max(it.guard, card.value + extra);
      const rally = traitN(card, "rally");
      if (rally > 0) it.rally = rally;
      // Gilded: thorns and toll are read where the blows land.
      it.thorns = traitN(card, "thorns");
      it.toll = traitN(card, "toll");
      break;
    }
    case "special":
      break;
  }
}

/**
 * THE LUCKY ROLL, thrown now (the base card, or a Loaded Dice rolling twice
 * and keeping the better). A 4, 5 or 6 lands on THEM, a 1, 2 or 3 on YOU.
 * Neither is a blow, so no guard stops it; smoke still swallows the half
 * aimed at them, and a mirror sends it back.
 */
function throwLuck(f: FighterState, it: Intent, rng: Rng, smothered: boolean, loaded: boolean, bonus = 0): void {
  const first = 1 + Math.floor(rng() * LUCKY_DIE_FACES);
  // Loaded Dice: a second throw off the same seeded rng, and the HIGHER face
  // is kept (higher is always better on this die). A tie keeps the first.
  const second = loaded ? 1 + Math.floor(rng() * LUCKY_DIE_FACES) : 0;
  const kept: 0 | 1 = second > first ? 1 : 0;
  const roll = kept === 1 ? second : first;
  const face = luckyFace(roll);
  // A levelled Loaded Dice adds its magnitude to a face that lands on them.
  it.raw = face > 0 && !smothered ? face + bonus : 0;
  it.piercing = true;
  const self = face < 0 ? -face : 0;
  it.selfDamage += self;
  it.events.push(
    loaded
      ? { kind: "luck", by: f.id, roll, add: it.raw, self, rolls: [first, second], kept }
      : { kind: "luck", by: f.id, roll, add: it.raw, self },
  );
}

/**
 * Play an ability, ON THIS TURN (v20.3).
 *
 * Anything that touches HEALTH or a COOLDOWN of the OTHER fighter is written
 * onto the intent rather than done here: side A's special is played before
 * side B's, so an Ox Charm applied inline would cap against full health on one
 * side and heal a Firecracker's burn on the other. resolveTurn applies both
 * sides' together, in one fixed order. Smoke and the mirror are read by
 * resolveTurn BEFORE either side plays, for the same reason.
 *
 * The `special` event comes first, then whatever the ability threw (a swing,
 * a Lucky Roll), so the TV names the card before it plays it.
 *
 * `mag` is the card's magnitude (`KitCard.value`, ABILITY_MAGNITUDE): the
 * Level 1 card carries ABILITY_BASE, so a Level 1 ability plays exactly as the
 * constants say.
 */
function playSpecial(
  f: FighterState,
  foe: FighterState,
  id: SpecialId,
  it: Intent,
  rng: Rng,
  smothered: boolean,
  mag: number = ABILITY_BASE[id],
): void {
  // v18: ONE USE. Playing it burns it, and playing it was your turn — there is
  // no cooldown because it never comes back.
  if (!f.spent.includes(id)) f.spent.push(id);
  it.events.push({ kind: "special", by: f.id, effect: id, note: specialText(id, mag) });
  switch (id) {
    case "gamble":
      throwLuck(f, it, rng, smothered, false);
      break;
    case "loaded-die":
      // v20.3: its own Lucky Roll, thrown now, rolled twice. It used to load
      // the NEXT Lucky Roll, which cost a turn that did nothing.
      throwLuck(f, it, rng, smothered, true, mag);
      break;
    case "whetstone": {
      // v20.3: the biggest weapon swings NOW for WHETSTONE_BONUS more, and then
      // rests as if it had been played. It used to put the bonus on the NEXT
      // hit, a turn that did nothing. v20.4: the biggest READY weapon; a
      // resting one stays resting.
      const slot = whetstoneSlot(f);
      const card = slot === null ? null : cardAt(f, slot);
      if (slot !== null && card) {
        playCard(f, card, it, rng, smothered, mag);
        it.restSlot = slot;
      } else {
        // No weapon card ready: the base Attack, sharpened.
        it.swung = true;
        const dmg = smothered ? 0 : STRIKE_DAMAGE + damageBonus(f) + mag;
        it.raw = dmg;
        it.events.push({ kind: "strike", by: f.id, damage: dmg });
      }
      break;
    }
    case "focus": {
      // v20.3: the card with the longest wait plays NOW, whatever it is, and
      // then rests again. It used to clear the wait for next turn.
      const slot = focusSlot(f);
      const card = slot === null ? null : cardAt(f, slot);
      if (slot !== null && card) {
        playCard(f, card, it, rng, smothered, mag);
        it.restSlot = slot;
      }
      break;
    }
    case "second-wind":
      // Every wait is over now, and you get your breath back.
      f.cooldowns = f.cooldowns.map(() => 0);
      it.heal += mag;
      break;
    case "smoke":
      // Read in resolveTurn: every attack on you THIS turn misses. v20.5: and
      // every resting card in your hand comes SMOKE_READY turns closer (on top
      // of this turn's own count down).
      it.events.push({ kind: "smothered", by: f.id, target: foe.id });
      f.cooldowns = f.cooldowns.map((w) => Math.max(0, w - mag));
      break;
    case "mirror":
      // Read in resolveTurn: every hit on you THIS turn goes back, whole.
      break;
    case "poison":
      // The first tick is at the end of this turn.
      refreshEffect(foe, "poison", mag);
      break;
    case "battle-cry":
      // One use, so it lasts the whole fight.
      dropEffect(f, id);
      addEffect(f, id, -1, mag);
      break;
    case "oath":
      // Armor for OATH_TURNS, counting the turn it is cast (it is read when
      // blows land, after both specials).
      dropEffect(f, id);
      addEffect(f, id, OATH_TURNS, mag);
      break;
    case "iron-will":
    case "ox":
      // v20.5: PASSIVES, never played (`cardReady` refuses them). The Lucky
      // Charm is read in resolveTurn step 3, the Ox Charm by `startingHp`.
      break;
    case "hex":
      // Read when blows LAND, which is after both specials, so it bites on the
      // turn it is cast whichever side cast it. Two turns: this one and the next.
      addEffect(foe, "hex", HEX_TURNS, mag);
      break;
    case "firecracker":
      if (!smothered) it.blast = mag;
      break;
    case "frost":
      it.frost = mag;
      {
        // v20.5: a war fan is a weapon. Playing it is also your Attack this
        // turn (a one-turn freeze that cost the whole turn measured at about
        // nothing: docs/BALANCE.md part twenty-six).
        it.swung = true;
        const dmg = smothered ? 0 : strikeDamage(f);
        it.raw = dmg;
        it.events.push({ kind: "strike", by: f.id, damage: dmg });
      }
      break;
  }
}

/**
 * Everything this fighter is trying to do this turn.
 *
 * `smothered` is passed IN rather than read here, and that is load-bearing:
 * it comes from what the OTHER fighter chose this turn (a Smoke Bomb), worked
 * out before either side plays, so neither corner's smoke is any better than
 * the other's.
 */
function intentOf(
  f: FighterState,
  foe: FighterState,
  a: BattleAction,
  rng: Rng,
  smothered: boolean,
): Intent {
  const it = emptyIntent();
  // v19.3: a bought card does what its KIND does, whichever slot it sits in.
  const card = a.kind === "card" ? cardAt(f, a.slot) : null;
  switch (a.kind) {
    // v20.5: the three DEFAULT moves, always there. The Attack takes your
    // bonuses (a waiting rally, the War Horn) like any swing.
    case "strike": {
      const dmg = smothered ? 0 : strikeDamage(f);
      it.swung = true;
      it.raw = dmg;
      it.events.push({ kind: "strike", by: f.id, damage: dmg });
      break;
    }
    case "tend":
      it.heal = TEND_HEAL;
      break;
    case "guard":
      it.guard = GUARD_VALUE;
      break;
    case "card":
      if (!card) break;
      if (card.kind === "special") {
        // Whatever they bought. It burns, and it was the turn.
        if (card.effect && !f.spent.includes(card.effect)) {
          playSpecial(f, foe, card.effect, it, rng, smothered, card.value);
          // Gilded: a surging ability leaves a rally; a warding one also holds;
          // a cleansing one clears poison on you (Gilded Smoke Bomb).
          it.surge = traitN(card, "surge");
          const ward = traitN(card, "ward");
          if (ward > 0) it.guard = Math.max(it.guard, ward);
          if (hasTrait(card, "cleanse")) it.cleanse = true;
        }
      } else {
        playCard(f, card, it, rng, smothered);
      }
      break;
    case "gamble":
      // THE LUCKY ROLL, v18: a card you PICK rather than a rider on a swing,
      // so it costs the turn and it burns. The roll IS the blow.
      playSpecial(f, foe, DEFAULT_ABILITY, it, rng, smothered);
      break;
  }

  // A rally is spent the moment you swing with it.
  if (it.swung && f.rally) {
    f.rally = 0;
    dropEffect(f, "rally");
  }
  return it;
}

/**
 * THE CARD FACE. `SPECIAL_TEXT` is the sentence the "i" button opens; this is
 * the few words that fit on the card itself, above the wait pips.
 *
 * It exists because the card was writing its own copy and drifted: it still
 * promised "1 weak, 6 crit" — the die ADDING to your blow — long after v17
 * made the die REPLACE it. One string, owned by the engine, read by every
 * surface, so a card cannot promise something the fight does not do.
 *
 * Keep each one at or under about 22 characters: an ability plate is a fixed
 * height and a longer line pushes the wait row off the card.
 */
/**
 * v20: the Lucky Roll's whole table, in words, derived from LUCKY_DIE_TABLE so
 * the card can never promise something the fight does not do.
 */
const LUCKY_FULL_RULE =
  "Roll it. " +
  [1, 2, 3].map((f) => `${f} hurts you ${-luckyFace(f)}`).join(", ") +
  ". " +
  [4, 5, 6].map((f) => `${f} hits them ${luckyFace(f)}`).join(", ") +
  ". No guard stops it.";

/**
 * Ukiyo Duels: what every ability's `KitCard.value` is at Level 1 (the
 * magnitude engine/types.ts ABILITY_MAGNITUDE names). Each is the constant
 * that ability always played with, so a Level 1 card is the lifted Reckoning
 * to the number; a level step raises the card's value from here. The Lucky
 * Roll, Focus Herb, Loaded Dice and the Mirror Charm add nothing at Level 1.
 */
export const ABILITY_BASE: Readonly<Record<SpecialId, number>> = {
  gamble: 0,
  whetstone: WHETSTONE_BONUS,
  "second-wind": SECOND_WIND_HEAL,
  focus: 0,
  smoke: SMOKE_READY,
  "iron-will": 1,
  "battle-cry": BATTLE_CRY_BONUS,
  oath: OATH_ARMOR,
  poison: POISON_TURNS,
  "loaded-die": 0,
  mirror: 0,
  firecracker: FIRECRACKER_DAMAGE,
  ox: OX_HEALTH,
  frost: FROST_TURNS,
  hex: HEX_REDUCTION,
};

/** v20.3: every ability acts on the turn it is played, and its card says so. */
export const SPECIAL_SHORT: Record<SpecialId, string> = {
  gamble: "Hits them, or you",
  whetstone: "Big hit, weapon rests",
  "second-wind": "Ready all, heal",
  focus: "Replay a resting card",
  smoke: "Dodge, ready faster",
  "iron-will": "Auto: survive a blow",
  "battle-cry": "Hit harder all fight",
  oath: `Tougher for ${OATH_TURNS} turns`,
  poison: "Slow damage",
  "loaded-die": "Lucky Roll, twice",
  mirror: "Send their hit back",
  firecracker: "Damage right now",
  ox: `+${OX_HEALTH} health all fight`,
  frost: "Hit, then freeze them",
  hex: "Weaken their hits",
};

/**
 * Player-facing, one line each, at the magnitude `n` the card carries (its
 * `KitCard.value`; Level 1 when left out). Plain English — see docs/PLAIN_ENGLISH.md.
 */
export function specialText(id: SpecialId, n: number = ABILITY_BASE[id]): string {
  const turns = (k: number) => `${k} turn${k === 1 ? "" : "s"}`;
  switch (id) {
    case "gamble":
      return LUCKY_FULL_RULE;
    case "whetstone":
      return `Swing your best ready weapon for ${n} more. That weapon then rests.`;
    case "second-wind":
      return `Every card is ready now, and you heal ${n}.`;
    case "focus":
      return n > 0
        ? `Your longest-resting card plays right now, for ${n} more.`
        : "Your longest-resting card plays right now.";
    case "smoke":
      return `Every attack on you this turn misses. Your cards ready ${n} sooner.`;
    case "iron-will":
      return `Works by itself: the first finishing hit leaves you on ${n}.`;
    case "battle-cry":
      return `You hit for ${n} more, all fight.`;
    case "oath":
      return `Hits on you land ${n} less for ${OATH_TURNS} turns.`;
    case "poison":
      return `They lose ${POISON_PER_TURN} a turn, for ${turns(n)}.`;
    case "loaded-die":
      return n > 0
        ? `A Lucky Roll now, rolled twice, keep the better. A hit on them lands ${n} more.`
        : "A Lucky Roll now, rolled twice, keep the better.";
    case "mirror":
      return n > 0
        ? `Hits on you this turn go back, each ${n} harder. You take none.`
        : "Hits on you this turn go back. You take none.";
    case "firecracker":
      return `Deals ${n} right now. No guard stops it.`;
    case "ox":
      return `Works by itself: start the fight with ${n} more health.`;
    case "frost":
      return n > 1
        ? `Your Attack now. Their next ${n} turns, every card they bought is frozen.`
        : `Your Attack now. Their next turn, every card they bought is frozen.`;
    case "hex":
      return `Their hits land for ${n} less, for ${HEX_TURNS} turns.`;
  }
}

/** Every ability's line at Level 1. */
export const SPECIAL_TEXT: Record<SpecialId, string> = Object.fromEntries(
  (Object.keys(ABILITY_BASE) as SpecialId[]).map((id) => [id, specialText(id)]),
) as Record<SpecialId, string>;

/**
 * Resolve one turn. Both actions land at once — see docs/REVAMP_V15.md §2 for
 * why the order is attacks → deaths → heals, and not any other order.
 *
 * Mutates both fighters and returns the turn's story.
 */
export function resolveTurn(
  a: FighterState,
  b: FighterState,
  actionA: BattleAction,
  actionB: BattleAction,
  rng: Rng,
  turn: number,
): TurnOutcome {
  // The slot rides on a played card only, so a base card's event is unchanged.
  const played = (f: FighterState, act: BattleAction): BattleEvent =>
    act.kind === "card"
      ? { kind: "played", by: f.id, action: act.kind, slot: act.slot }
      : { kind: "played", by: f.id, action: act.kind };
  const events: BattleEvent[] = [played(a, actionA), played(b, actionB)];
  const hpBeforeA = a.hp;
  const hpBeforeB = b.hp;

  // 1. v20.3: SMOKE AND THE MIRROR ACT ON THIS TURN. Both are read off what
  //    each side CHOSE, before either side plays anything, so neither corner's
  //    is any better than the other's (side A's intent is worked out first).
  const smokeA = abilityOf(a, actionA) === "smoke";
  const smokeB = abilityOf(b, actionB) === "smoke";
  const mirrorA = abilityOf(a, actionA) === "mirror";
  const mirrorB = abilityOf(b, actionB) === "mirror";
  // A levelled Mirror Charm sends each hit back this much harder.
  const mirrorBonus = (f: FighterState, act: BattleAction) => cardAt(f, act.slot)?.value ?? 0;

  // Intents, including any one-shot played as the action.
  const ia = intentOf(a, b, actionA, rng, smokeB);
  const ib = intentOf(b, a, actionB, rng, smokeA);
  events.push(...ia.events, ...ib.events);

  // v19.3: A DEFEND NEVER HURTS THE ATTACKER. A guard holds what it holds and
  // nothing else; the Mirror Charm, an ability that says so on its card, is
  // the one thing that sends damage back.
  const reflected = { a: 0, b: 0 };
  // v20.4: what each side's GUARD (a Defend, a shield, a warding mend; not
  // armor) took off a blow this turn. A rally fires only when this is above 0.
  const stopped = { a: 0, b: 0 };
  // Gilded thorns: what each side's guard sent back at the attacker this turn.
  const thorned = { a: 0, b: 0 };
  /**
   * One blow, from `attacker` at `defender` (whose intent is `dit`). `blow` is
   * the swing itself unless this is a twin's second blow, which takes no
   * crit and so never sunders, and whose event is the perk's own.
   */
  const landed = (
    it: Intent,
    attacker: FighterState,
    defender: FighterState,
    mirror: number | null,
    dit: Intent,
    twin = false,
  ) => {
    // A hex takes the edge off before any guard sees the blow, and the swing's
    // own event is corrected to match, so the TV never shows a number that did
    // not land.
    let raw = twin ? it.twin : it.raw;
    if (raw > 0 && hasEffect(attacker, "hex")) {
      raw = Math.max(0, raw - effectN(attacker, "hex", HEX_REDUCTION));
      if (!twin) {
        for (const ev of it.events) {
          if (ev.kind === "swing" || ev.kind === "strike") ev.damage = raw;
          // The Lucky Roll carries its blow as `add`: missed here, a hexed roll
          // showed the TV 2 more than it landed (found by fightMath.test.ts).
          if (ev.kind === "luck") ev.add = raw;
        }
      }
    }
    if (raw <= 0) return 0;
    if (twin) events.push({ kind: "perk", by: attacker.id, perk: "twin", amount: raw, target: defender.id });
    // v20.3: A MIRROR TAKES NONE OF IT. The whole hit goes back at whoever
    // threw it, and the one holding the mirror loses nothing.
    if (mirror !== null) {
      if (defender === a) reflected.a += raw + mirror;
      else reflected.b += raw + mirror;
      return 0;
    }
    if (it.piercing) return raw;
    // Gilded sunder: a crit goes straight through the guard (armor still holds).
    const sunder = !twin && it.sunder && dit.guard > 0;
    if (sunder) events.push({ kind: "perk", by: attacker.id, perk: "sunder", target: defender.id });
    const guard = sunder ? 0 : dit.guard;
    const held = Math.min(raw, Math.max(0, guard - it.pierce));
    if (defender === a) stopped.a += held;
    else stopped.b += held;
    // Gilded thorns: a guard that holds any of a blow sends n back at the attacker.
    if (held > 0 && dit.thorns > 0) {
      if (defender === a) thorned.a += dit.thorns;
      else thorned.b += dit.thorns;
      events.push({ kind: "perk", by: defender.id, perk: "thorns", amount: dit.thorns, target: attacker.id });
    }
    const def = Math.max(0, guard + armorOf(defender) - it.pierce);
    const through = Math.max(0, raw - def);
    if (def > 0 && through === 0) {
      // Stopped dead. Nothing lands, on either of them.
      events.push({ kind: "guarded", by: defender.id, stopped: raw });
    } else if (def > 0 || dit.guard > 0) {
      events.push({ kind: "soaked", by: defender.id, guard: def, through });
    }
    return through;
  };

  // 2. Both blows land at once (a twin's second blow right after its first).
  const mB = mirrorB ? mirrorBonus(b, actionB) : null;
  const mA = mirrorA ? mirrorBonus(a, actionA) : null;
  const toB = landed(ia, a, b, mB, ib) + (ia.twinned ? landed(ia, a, b, mB, ib, true) : 0);
  const toA = landed(ib, b, a, mA, ia) + (ib.twinned ? landed(ib, b, a, mA, ia, true) : 0);
  b.hp -= toB;
  a.hp -= toA;
  // v20.5: what each side has dealt the other, for the turn cap's tiebreak.
  a.dealt = (a.dealt ?? 0) + toB;
  b.dealt = (b.dealt ?? 0) + toA;
  a.hp -= ia.selfDamage;
  b.hp -= ib.selfDamage;
  // Thorns land with the blows: `thorned.a` is what A's guard sent back at B.
  if (thorned.a > 0) {
    b.hp -= thorned.a;
    a.dealt = (a.dealt ?? 0) + thorned.a;
  }
  if (thorned.b > 0) {
    a.hp -= thorned.b;
    b.dealt = (b.dealt ?? 0) + thorned.b;
  }

  // A Firecracker goes off with the blows. No guard stops it and no mirror
  // sends it back: it is not a hit. (A Smoke Bomb does make it miss: it never
  // reached the intent.)
  if (ia.blast > 0) {
    b.hp -= ia.blast;
    a.dealt = (a.dealt ?? 0) + ia.blast;
    events.push({ kind: "blast", by: a.id, damage: ia.blast });
  }
  if (ib.blast > 0) {
    a.hp -= ib.blast;
    b.dealt = (b.dealt ?? 0) + ib.blast;
    events.push({ kind: "blast", by: b.id, damage: ib.blast });
  }

  // The mirror's answer: the whole hit, back at whoever threw it, straight
  // through anything (it is the mirror's, not a blow anybody can guard).
  if (reflected.a > 0) {
    b.hp -= reflected.a;
    a.dealt = (a.dealt ?? 0) + reflected.a;
    events.push({ kind: "reflect", by: a.id, damage: reflected.a });
  }
  if (reflected.b > 0) {
    a.hp -= reflected.b;
    b.dealt = (b.dealt ?? 0) + reflected.b;
    events.push({ kind: "reflect", by: b.id, damage: reflected.b });
  }

  // 3. THE LUCKY CHARM (v20.5, a passive): held in an ability slot, it
  //    catches the first hit that would finish you and leaves you on 1, then
  //    burns. It never cost a turn; it used to (the owner: "it requires a turn
  //    to get a turn"). Anything that lands with the blows counts (a blow, a
  //    Firecracker, a mirrored hit, your own Lucky Roll); poison, at the end of
  //    the turn, does not.
  for (const f of [a, b]) {
    if (f.hp <= 0 && holdsPassive(f, "iron-will")) {
      // A levelled charm leaves you on more (its value), never past full.
      const charm = f.kit.cards.find((c) => c?.kind === "special" && c.effect === "iron-will");
      f.hp = Math.max(1, Math.min(f.maxHp, charm?.value ?? ABILITY_BASE["iron-will"]));
      f.spent.push("iron-will");
      events.push({ kind: "saved", by: f.id });
      // Gilded: a surging charm also sets up the next hit when it saves you.
      const surge = charm ? traitN(charm, "surge") : 0;
      if (surge > 0) {
        setRally(f, surge);
        events.push({ kind: "perk", by: f.id, perk: "surge", amount: surge });
      }
    }
  }

  // 4. ONLY NOW do heals apply. Mending is not a save against a blow that has
  //    already landed — that is the whole reason guarding exists.
  //    A draining weapon heals here too, and only off a swing that got through,
  //    so it can never keep its owner alive through the blow that killed them.
  for (const [f, it, dealt] of [
    [a, ia, toB],
    [b, ib, toA],
  ] as const) {
    if (f.hp <= 0) continue;
    const amount = it.heal + (dealt > 0 ? it.drain : 0);
    if (amount > 0) {
      const before = f.hp;
      f.hp = Math.min(f.maxHp, f.hp + amount);
      events.push({ kind: "mend", by: f.id, amount: f.hp - before });
    }
    // Cleansed BEFORE step 5, so the poison it clears does not get one last bite.
    if (it.cleanse) dropEffect(f, "poison");
  }

  // v20 perks that ride on a hit that LANDED: venom and chill. And the ones a
  // card sets up for later: a rally waits for your next hit, regen starts
  // ticking at the end of the next turn.
  //
  // v20.4 (docs/BALANCE.md part twenty-three): A RALLY IS EARNED. It fires only
  // when the guard that carries it stopped some of a blow this turn; raised
  // into a turn nothing came at it, it does nothing but guard. And it never
  // stacks: a new rally REPLACES one still waiting, it is not added to it.
  for (const [f, foe, it, dealt, held] of [
    [a, b, ia, toB, stopped.a],
    [b, a, ib, toA, stopped.b],
  ] as const) {
    // Venom bites like a Poison Vial: the first tick at the end of this turn.
    if (dealt > 0 && it.venom > 0 && foe.hp > 0) refreshEffect(foe, "poison", it.venom);
    if (it.rally > 0 && held > 0 && f.hp > 0) setRally(f, it.rally);
    // Gilded echo (a crit) and surge (an ability) leave a rally the same way.
    if (it.echo > 0 && f.hp > 0) {
      setRally(f, it.echo);
      events.push({ kind: "perk", by: f.id, perk: "echo", amount: it.echo });
    }
    if (it.surge > 0 && f.hp > 0) {
      setRally(f, it.surge);
      events.push({ kind: "perk", by: f.id, perk: "surge", amount: it.surge });
    }
  }

  // 5. Poison bites at the end of the turn, after any mending.
  for (const f of [a, b]) {
    const p = f.effects.find((e) => e.from === "poison");
    if (p && f.hp > 0) {
      // ONE a turn, not two. Poison is unblockable damage, so it is the
      // single steepest effect in the game — measured, it alone moved
      // best-versus-mid by twelve points at two a turn.
      f.hp -= POISON_PER_TURN;
      const poisoner = f === a ? b : a;
      poisoner.dealt = (poisoner.dealt ?? 0) + POISON_PER_TURN;
      events.push({ kind: "poison", on: f.id, damage: POISON_PER_TURN });
    }
    // v20 regen: a little back at the end of each turn it runs (not the turn
    // it was eaten on; that turn's heal is the mend itself).
    if (hasEffect(f, "regen") && f.hp > 0) {
      const before = f.hp;
      f.hp = Math.min(f.maxHp, f.hp + REGEN_PER_TURN);
      if (f.hp > before) events.push({ kind: "mend", by: f.id, amount: f.hp - before });
    }
  }
  // Regen starts AFTER this turn's tick, so it heals on each of the next n
  // turns (one more than n here, because step 6 counts this turn down).
  for (const [f, it] of [
    [a, ia],
    [b, ib],
  ] as const) {
    if (it.regen > 0 && f.hp > 0) refreshEffect(f, "regen", it.regen + 1);
  }

  // 6. Waits and effect timers, slot by slot (v19.3). The card just played
  //    starts its own wait; every other slot's wait comes down one. An
  //    ability never waits (it burns), so its slot stays at 0; a card an
  //    ability played (Whetstone, Focus Herb) starts its wait as if played.
  // The slot whose card started its rest this turn (played, or played by an ability).
  const restingSlot = (f: FighterState, act: BattleAction, it: Intent): number | undefined => {
    if (act.kind === "card" && cardAt(f, act.slot)?.kind !== "special") return act.slot;
    return it.restSlot;
  };
  for (const [f, act, it] of [
    [a, actionA, ia],
    [b, actionB, ib],
  ] as const) {
    const playedSlot = act.kind === "card" ? act.slot : undefined;
    // v20.5: a frozen hand's waits stand still for the turn the ice holds.
    const iced = hasEffect(f, "frost");
    // Gilded flow: a crit takes `restCut` off the swinging card's rest, never below 1.
    const rest = (card: KitCard, i: number) => {
      const cut = Math.min(card.cooldown, Math.max(1, card.cooldown - it.restCut));
      if (cut < card.cooldown) events.push({ kind: "perk", by: f.id, perk: "flow", amount: card.cooldown - cut, slot: i });
      return cut;
    };
    f.cooldowns = f.kit.cards.map((card, i) => {
      if (i === playedSlot && card && card.kind !== "special") return rest(card, i);
      if (i === it.restSlot && card) return rest(card, i);
      if (iced && card && card.kind !== "special") return f.cooldowns[i] ?? 0;
      return Math.max(0, (f.cooldowns[i] ?? 0) - 1);
    });
    for (const e of f.effects) if (e.turns > 0) e.turns -= 1;
    f.effects = f.effects.filter((e) => e.turns !== 0);
  }
  // Gilded toll: a guard that held part of a blow and let none of it through
  // makes the card the attacker used rest n more (a default move never rests).
  for (const [def, att, dit, act, ait, held, through] of [
    [a, b, ia, actionB, ib, stopped.a, toA],
    [b, a, ib, actionA, ia, stopped.b, toB],
  ] as const) {
    if (dit.toll <= 0 || held <= 0 || through > 0) continue;
    const slot = restingSlot(att, act, ait);
    if (slot === undefined || !att.kit.cards[slot]) continue;
    att.cooldowns[slot] = (att.cooldowns[slot] ?? 0) + dit.toll;
    events.push({ kind: "perk", by: def.id, perk: "toll", amount: dit.toll, target: att.id, slot });
  }
  // v20.5 FROST: lands AFTER this turn's timers have counted down, so the
  // move they chose THIS turn plays out in full (both choose at once) and
  // the ice holds for exactly their next FROST_TURNS turns: every bought card
  // is locked (`cardReady`), only the defaults and abilities are left.
  if (ia.frost > 0) refreshEffect(b, "frost", ia.frost);
  if (ib.frost > 0) refreshEffect(a, "frost", ib.frost);
  const chill = (f: FighterState) =>
    f.kit.cards.forEach((card, i) => {
      if (card?.kind === "weapon") f.cooldowns[i] += CHILL_TURNS;
    });
  if (ia.chill && toB > 0) chill(b);
  if (ib.chill && toA > 0) chill(a);

  // 7. Who is standing. Nobody draws. If BOTH fell, it is OVERTIME: both get
  //    back up on half their health and the bout goes on. Nothing else resets
  //    (waits, burnt abilities, poison and every other effect carry over), and
  //    it can happen again.
  //
  //    The one exception is the LAST turn, which has no turn after it to go
  //    on into. v20.5 (the owner: full transparency at the cap): a double
  //    knockout there is settled by the health each had at the START of the
  //    turn, then by total damage dealt in the bout, then a seeded coin; the
  //    winner stays up on 1. Every ending writes a "decided" event and
  //    `TurnOutcome.decided` with the reason and the numbers compared.
  let winnerId: string | undefined;
  let over = false;
  let decided: BoutDecision | undefined;
  const record = (d: Omit<BoutDecision, "health" | "dealt">, health: [number, number]) => {
    decided = {
      ...d,
      health: { [a.id]: health[0], [b.id]: health[1] },
      dealt: { [a.id]: a.dealt ?? 0, [b.id]: b.dealt ?? 0 },
    };
    events.push({ kind: "decided", ...decided });
  };
  if (a.hp <= 0 && b.hp <= 0 && turn < MAX_TURNS) {
    a.hp = overtimeHp(a);
    b.hp = overtimeHp(b);
    events.push({ kind: "overtime" });
  } else if (a.hp <= 0 && b.hp <= 0) {
    const s = settleBy(a, b, [hpBeforeA, hpBeforeB], rng);
    const loser = s.winner === a ? b : a;
    s.winner.hp = 1;
    record({ decidedBy: "double-ko", tiebreak: s.by, winner: s.winner.id, loser: loser.id }, [hpBeforeA, hpBeforeB]);
  } else if (a.hp <= 0 || b.hp <= 0) {
    const loser = a.hp <= 0 ? a : b;
    const winner = loser === a ? b : a;
    record({ decidedBy: "ko", winner: winner.id, loser: loser.id }, [Math.max(0, a.hp), Math.max(0, b.hp)]);
  }
  if (a.hp <= 0) {
    a.hp = 0;
    events.push({ kind: "down", who: a.id });
    winnerId = b.id;
    over = true;
  } else if (b.hp <= 0) {
    b.hp = 0;
    events.push({ kind: "down", who: b.id });
    winnerId = a.id;
    over = true;
  } else if (turn >= MAX_TURNS) {
    over = true;
    // v20.5: health left, then total damage dealt, then a seeded coin flip,
    // and the reason is recorded before the loser goes down.
    const s = settleBy(a, b, [a.hp, b.hp], rng);
    const loser = s.winner === a ? b : a;
    winnerId = s.winner.id;
    const by: DecidedBy = s.by === "health" ? "cap-health" : s.by === "damage" ? "cap-damage" : "cap-coin";
    record({ decidedBy: by, winner: s.winner.id, loser: loser.id }, [a.hp, b.hp]);
    // The cap's loser goes DOWN like any other (v19.2). With no event the TV
    // had no knockout to play inside the held turn, and a fight that simply
    // stopped read as a glitch; overtime made that ending far more common.
    loser.hp = 0;
    events.push({ kind: "down", who: loser.id });
  }

  return {
    turn,
    events,
    hp: { [a.id]: a.hp, [b.id]: b.hp },
    over,
    winnerId,
    ...(decided ? { decided } : {}),
  };
}

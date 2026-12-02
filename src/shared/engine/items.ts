// Lifted from ukiyo@27cfd27 (items.ts); diverges from Ukiyo on purpose (levels, Gilding, online duels).
/**
 * WHAT COINS BUY.
 *
 * v15 rebuilt this around the turn-based Reckoning (docs/REVAMP_V15.md). Four
 * slots, and each one is an ACTION you can take in a fight:
 *
 *   weapon   -> Swing it.      damage, then a cooldown
 *   shield   -> Hold it up.    guard,  then a cooldown
 *   mend     -> Patch up.      heals at the END of a turn
 *   special  -> One use, whole fight, and each does its own specific thing
 *
 * NAMES ARE PLAIN ON PURPOSE. v14 called these The Drowned Crown, Stormglass
 * and the Hexing Coin, and a player at a stall could not tell what any of them
 * were, let alone what they did. A steel sword is a steel sword.
 *
 * v16 (docs/REVAMP_V16.md): FOUR KINDS. A player sees attack / defend / heal /
 * ability (`KIND_OF_SLOT`), each with its own color on every surface. Some
 * items carry a TRAIT (pierce, drain, keen, cleanse), so two weapons
 * with close numbers still play differently.
 *
 * v17 (docs/REVAMP_V17.md) changed three things here:
 *  - `cost` is now `price`, and it is a price again: the market browses first
 *    and auctions only what two people both wanted, so the number on the card
 *    is what most items actually sell for;
 *  - ABILITIES ARE REUSABLE, on a cooldown, so every one of them carries a
 *    wait. v18 reversed that: an ability is used ONCE a fight and costs your
 *    whole turn, so it is never added to a move and never rests. Its `cooldown`
 *    is 0 and means nothing; `spent` is what says it is gone.
 *
 * WORTH IS DELIBERATELY MODEST, and that is a measured decision rather than
 * generosity — see docs/BALANCE.md. Gear moves your chance of taking the ring
 * by about 28 points, and 28 points cannot justify a 55-coin kit against any
 * prize this night can afford to mint. Priced high, NOT SPENDING was simply the
 * winning line, which is where v14's "somebody finished on 92 coins" came from.
 * The big swing is the BET, not the kit.
 *
 * Nothing here is a straight upgrade ladder. A dagger every turn out-damages an
 * axe every third turn over time; what the axe buys is BURST (it gets through a
 * guard, and a lucky bite can end a fight) and it pays for that in being
 * telegraphed. That is deliberate: if the dearest item were simply the best,
 * the market would decide the night. The win rates that say the trade is fair
 * are measured on the real catalog in tests/unit/turns.test.ts, including
 * the best kit anybody can assemble out of all of them.
 *
 * v19.2 (docs/REVAMP_V19.md section 9 item 7): BIGGER GUARDS AND HEALS. A
 * playtest saw "max 3 points" on every defend and heal card, and measuring
 * agreed: under the shared fight policy a plain guard of 2 or 3 buys no win
 * rate at all over the free Defend 1, because it stops less than the blow it
 * is held up against, and a heal of 2 measured below zero too. So guards now
 * run to 6 and heals to 5, and every guard and heal is measured beating the
 * free baseline. v19.3: a guard never hits back (no riposte, no thorns; the
 * user's rule), so a small guard earns its place by being cheap or quick.
 * What keeps the big ones fair is the WAIT. Priced off what each one
 * measurably buys (tests/unit/itemBalance.test.ts).
 *
 * v19.4 (docs/BALANCE.md part eleven): MORE BIG CARDS, AND EVERY BIG ONE
 * RESTS. Eight guards hold 5 or 6 and seven heals put back 5 or 6 (heals now
 * run to 6), and every attack of 5 waits two turns, every attack of 6 or more
 * three.
 *
 * v20.1 (docs/BALANCE.md part sixteen): EVERY BOUGHT CARD RESTS, one turn at
 * least and six at most (the user's rule; the base Attack, Defend and Heal are
 * the floor that never rests). The hand is four card slots and two ability
 * slots, so the four-weapon stack no longer gives up a card for its abilities;
 * its 6s and 7s rest four or five turns, and the slow big weapons measure
 * cheap (three or four coins) because over a bout they throw less than a
 * quick one.
 *
 * v20.3 (docs/BALANCE.md part twenty-one): THE FULL RE-FIT. Every card is
 * measured as the card just added to real shopping-trip hands (in whichever
 * slot it helps most), against a panel of other shopped hands
 * (tests/helpers/fightLab.ts, scripts/balance-matrix.ts), and priced at what
 * it adds: every card now sits inside 2x of one catalog-wide median value
 * per coin, where weapons used to buy 4.4 win-rate points a coin, guards 0.5
 * and heals 1.0. A keen, draining, venomous or chilling weapon rests two turns
 * or more (the user: a crit on a 5 or 6 with a one-turn rest "is OP"); every
 * guard carries a perk (a rally sets up your next hit; v20.3 also had a brace
 * that healed, retired in v20.4; none hits back), because a plain guard measured worth less than the free
 * Heal it displaced; the big weapons cost five because four of them cover each
 * other's rests.
 *
 * v20.4 (docs/BALANCE.md part twenty-three): THE GUARDS AND THE WHETSTONE, after
 * a real six-person night ("all the shields having plus attack or heal is
 * kinda broken", "Whetstone seems pretty powerful too"). Measured, the guard
 * that also healed (brace) was what stalled bouts to the turn cap, and a rally
 * fired whether or not anything was blocked. Now every guard rallies, only
 * when it stops a hit, and rests a turn longer; the Whetstone swings only a
 * READY weapon. Prices re-fitted by the lab.
 */

import type { BaseAction, BattleKit, KitCard, KitTrait, SpecialId } from "./turns";
import {
  ABILITY_BASE,
  BITE_ROLL,
  CHILL_TURNS,
  KEEN_BITE_FROM,
  GUARD_VALUE,
  REGEN_PER_TURN,
  SPECIAL_TEXT,
  STRIKE_DAMAGE,
  TEND_HEAL,
} from "./turns";

export const ITEM_SLOTS = ["weapon", "shield", "mend", "special"] as const;
export type ItemSlot = (typeof ITEM_SLOTS)[number];

/**
 * The four KINDS a player sees (v16): every surface colors and names an item
 * by its kind, never by its slot. The slot is the engine's word for the same
 * thing and stays the key of a loadout.
 */
export type ItemKind = "attack" | "defend" | "heal" | "ability";
export const ITEM_KINDS = ["attack", "defend", "heal", "ability"] as const;
export const KIND_OF_SLOT: Record<ItemSlot, ItemKind> = {
  weapon: "attack",
  shield: "defend",
  mend: "heal",
  special: "ability",
};

/**
 * v20.1 (user-decided): THE HAND IS FOUR CARD SLOTS AND TWO ABILITY SLOTS.
 * Indices 0-3 hold up to four bought attack / defend / heal cards; indices 4-5
 * hold up to two bought abilities. v20.5: the defaults (Attack, Defend, Heal
 * and the Lucky Roll) are always there OUTSIDE these six. Always exactly
 * LOADOUT_SLOTS long; each entry an item id or null, and a slot is empty when
 * the player owns too few (a bare player's hand is all empty). `Item.slot` is
 * the item's KIND marker (weapon / shield / mend / special), not where it
 * sits. A move `{ kind: "card", slot }` names an index in this six-entry hand.
 *
 * v19.3's four free slots (any kind in any slot) and the pre-v19.3
 * `{ weapon, shield, mend, special }` record both still load
 * (`normalizeLoadout`): each card is moved into the section of its kind.
 */
export const CARD_SLOTS = 4;
export const ABILITY_SLOTS = 2;
export const LOADOUT_SLOTS = CARD_SLOTS + ABILITY_SLOTS;
export type Loadout = (string | null)[];

/** Is hand index `i` an ability slot (4 or 5)? */
export function isAbilitySlot(i: number): boolean {
  return i >= CARD_SLOTS && i < LOADOUT_SLOTS;
}

/** Six empty slots. */
export function emptyLoadout(): Loadout {
  return Array.from({ length: LOADOUT_SLOTS }, () => null);
}

/** Does this item belong in an ability slot (an ability or the Lucky Roll)? */
function isAbilityItem(item: Item): boolean {
  return item.slot === "special";
}

/**
 * v20.5: can this item go in a hand at all? The defaults never do: Attack,
 * Defend, Heal and the Lucky Roll are always there, outside the hand. A hand
 * (an old save, a phone on an old build) that still carries the Lucky Roll in
 * an ability slot has it dropped, which frees the slot; it is never a second
 * Roll.
 */
function slottable(item: Item): boolean {
  return !isBaseCard(item.id);
}

/**
 * Lay a list of ids into a six-slot hand: cards into 0-3, abilities into 4-5,
 * each id once, in order. `fixed` (a six-entry hand) keeps every id that is
 * already in the right section where it is; everything else is packed into
 * the first free slot of its section, and what does not fit is dropped.
 */
function layOut(ids: readonly unknown[], fixed: boolean): Loadout {
  const out = emptyLoadout();
  const seen = new Set<string>();
  const rest: Item[] = [];
  ids.forEach((id, i) => {
    const item = typeof id === "string" ? getItem(id) : null;
    if (!item || !slottable(item) || seen.has(item.id)) return;
    seen.add(item.id);
    if (fixed && i < LOADOUT_SLOTS && isAbilitySlot(i) === isAbilityItem(item)) out[i] = item.id;
    else rest.push(item);
  });
  for (const item of rest) {
    const from = isAbilityItem(item) ? CARD_SLOTS : 0;
    const to = isAbilityItem(item) ? LOADOUT_SLOTS : CARD_SLOTS;
    for (let i = from; i < to; i++) {
      if (out[i] === null) {
        out[i] = item.id;
        break;
      }
    }
  }
  return out;
}

/**
 * Any stored or received loadout, as six slots. A six-entry hand keeps its
 * positions; anything shorter (a v19.3 / v20 four-slot hand) and the pre-v19.3
 * record are laid out by kind. Unknown ids become null, so a renamed item can
 * never crash a night.
 */
export function normalizeLoadout(raw: unknown): Loadout {
  // An array, an array that was spread into an object ({"0": id, ...}: one
  // `{ ...loadout }` turned a hand into that and the next read wiped it), or
  // the pre-v19.3 per-kind record.
  const rec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const ids: unknown[] = Array.isArray(raw)
    ? raw
    : rec && Object.keys(rec).some((k) => /^\d+$/.test(k))
      ? Array.from({ length: LOADOUT_SLOTS }, (_, i) => rec[String(i)] ?? null)
      : rec
        ? ITEM_SLOTS.map((k) => rec[k] ?? null)
        : [];
  return layOut(ids, ids.length === LOADOUT_SLOTS);
}

/**
 * The first empty slot, or -1 when none is free. With an item id, the first
 * empty slot of the section that item goes in (a card slot or an ability slot).
 */
export function freeSlot(loadout: Loadout, itemId?: string): number {
  const hand = normalizeLoadout(loadout);
  const item = itemId ? getItem(itemId) : null;
  if (item && !slottable(item)) return -1;
  if (!item) return hand.findIndex((id) => id === null);
  const from = isAbilityItem(item) ? CARD_SLOTS : 0;
  const to = isAbilityItem(item) ? LOADOUT_SLOTS : CARD_SLOTS;
  for (let i = from; i < to; i++) if (hand[i] === null) return i;
  return -1;
}

/**
 * What makes two items with similar numbers play differently. The battle owns
 * the mechanics (lib/battle/turns.ts); this is the same shape under the
 * catalog's name.
 */
export type ItemTrait = KitTrait;

export interface Item {
  id: string;
  /** Player-facing, and plain. */
  name: string;
  slot: ItemSlot;
  /**
   * What it costs, in coins. Uncontested, this is exactly what the buyer pays;
   * contested, it is where the bidding opens. Fitted against measured strength
   * — see tests/unit/itemBalance.test.ts, which fails the build if any item
   * drifts away from what its slot charges per point of value.
   */
  price: number;
  /** weapon: what it hits for. shield: what it holds. mend: what it heals. */
  value: number;
  /** Turns before it can be used again. 0 means every turn. */
  cooldown: number;
  /** Specials only: which one-shot effect. */
  special?: SpecialId;
  /** v20.5, weapons only: what a bite adds (on a 6; a keen edge on a 5 too). */
  crit?: number;
  trait?: ItemTrait;
  /**
   * v20: one of the four BASE cards everybody owns (Attack, Defend, Heal, the
   * Lucky Roll). Never sold; plays the base action it names.
   */
  base?: BaseAction;
  /** <= 4 words, for a card face. Numbers live in value/cooldown, not here. */
  short: string;
  /** One short line, in plain English, saying what it DOES. */
  text: string;
}

const wait = (cooldown: number): string =>
  cooldown === 0
    ? "every turn"
    : cooldown === 1
      ? "then wait a turn"
      : `then wait ${cooldown} turns`;
/** "Hits for 4, then wait a turn." One sentence, built the same way for all. */
const hits = (value: number, cooldown: number, crit: string, extra = ""): string =>
  `Hits for ${value}, ${wait(cooldown)}. ${crit}${extra ? ` ${extra}` : ""}`;
/** v20.5: a weapon's own crit, in words: "Crit +3 on a 6." (a keen edge says "on a 5 too" itself). */
const critText = (crit: number): string => `Crit +${crit} on a ${BITE_ROLL}.`;
const holds = (value: number, cooldown: number, extra = ""): string =>
  `Holds off ${value}, ${wait(cooldown)}.${extra ? ` ${extra}` : ""}`;
const heals = (value: number, cooldown: number, extra = ""): string =>
  `Heals ${value}, ${wait(cooldown)}.${extra ? ` ${extra}` : ""}`;

/**
 * v20: EVERY PERK, IN ONE PLAIN SENTENCE. The card's own line and the "i"
 * sheet both read it from here, so a perk cannot say one thing on the card
 * and do another in the fight.
 */
export function traitText(trait: ItemTrait | undefined): string {
  switch (trait?.t) {
    case "pierce":
      return `Ignores ${trait.n} of their guard.`;
    case "drain":
      return `Heals you ${trait.n} when it lands.`;
    case "keen":
      return `Crits on a ${KEEN_BITE_FROM} too.`;
    case "cleanse":
      return "Clears poison too.";
    case "venom":
      return `A hit poisons them: 1 a turn for ${trait.n} ${trait.n === 1 ? "turn" : "turns"}.`;
    case "chill":
      return `A hit: their weapons wait ${CHILL_TURNS} more.`;
    case "rally":
      // v20.4: earned, only when this guard stops a hit.
      return `Block a hit: your next hit lands ${trait.n} more.`;
    case "regen":
      return `Then heals ${REGEN_PER_TURN} a turn for ${trait.n} ${trait.n === 1 ? "turn" : "turns"}.`;
    case "ward":
      return `Also holds off ${trait.n} this turn.`;
    // Ukiyo Duels: the Gilded-only perks. A "crit" is the card's big roll (its 6).
    case "thorns":
      return `When it blocks a hit, the attacker takes ${trait.n}.`;
    case "flow":
      return "A crit makes it rest 1 turn less.";
    case "echo":
      return `A crit: your next hit lands ${trait.n} more.`;
    case "sunder":
      return "A crit goes straight through their guard.";
    case "twin":
      return `Also throws a second hit of ${trait.n}.`;
    case "toll":
      return `Block a whole hit: the card they used rests ${trait.n} more.`;
    case "surge":
      return `Also: your next hit lands ${trait.n} more.`;
    default:
      return "";
  }
}

/** The perk's NAME, for the "i" sheet's heading row. Empty with no perk. */
export function traitName(trait: ItemTrait | undefined): string {
  switch (trait?.t) {
    case "pierce":
      return "Pierce";
    case "drain":
      return "Lifesteal";
    case "keen":
      return "Keen";
    case "cleanse":
      return "Cleanse";
    case "venom":
      return "Venom";
    case "chill":
      return "Chill";
    case "rally":
      return "Rally";
    case "regen":
      return "Regen";
    case "ward":
      return "Ward";
    case "thorns":
      return "Thorns";
    case "flow":
      return "Flow";
    case "echo":
      return "Echo";
    case "sunder":
      return "Sunder";
    case "twin":
      return "Twin";
    case "toll":
      return "Toll";
    case "surge":
      return "Surge";
    default:
      return "";
  }
}

/**
 * A weapon. `crit` (v20.5) is what its bite adds on a 6 (a keen edge: a 5 or
 * a 6), its own number, mostly 2-4 (the owner: "not all +6").
 */
function weapon(id: string, name: string, price: number, value: number, cooldown: number, crit: number, short: string, trait?: ItemTrait): Item {
  return { id, name, slot: "weapon", price, value, cooldown, crit, short, trait, text: hits(value, cooldown, critText(crit), traitText(trait)) };
}
/** A guard only ever holds and never hits back (v19.3); a hit it stops rallies (v20, v20.4). */
function shield(id: string, name: string, price: number, value: number, cooldown: number, short: string, trait?: ItemTrait): Item {
  return { id, name, slot: "shield", price, value, cooldown, short, trait, text: holds(value, cooldown, traitText(trait)) };
}
function mend(id: string, name: string, price: number, value: number, cooldown: number, short: string, trait?: ItemTrait): Item {
  return { id, name, slot: "mend", price, value, cooldown, short, trait, text: heals(value, cooldown, traitText(trait)) };
}
/**
 * An ability. `cooldown` is 0 and means nothing (v18: an ability burns, it
 * never rests). `value` is its Level 1 magnitude (Ukiyo Duels: ABILITY_BASE),
 * which the fight reads off the card and a level raises.
 */
function ability(id: string, name: string, price: number, special: SpecialId, cooldown: number, short: string): Item {
  return { id, name, slot: "special", price, value: ABILITY_BASE[special], cooldown, special, short, text: SPECIAL_TEXT[special] };
}

/**
 * The catalog: 68 items (18 attack, 18 defend, 18 heal, 14 ability; v20
 * added ten perk cards). The v16 ids and names are FROZEN by
 * docs/REVAMP_V16.md (v17 added two bows, v19.2 seven guards and seven heals,
 * so the market can deal 15 of a kind a night at 7 players without repeating);
 * numbers are fitted here. No two items in a kind share a shape (value, wait,
 * trait), so a lot is always a different decision, never a renamed copy.
 *
 * The rules the numbers answer to, each pinned by a test:
 *  - throughput never RISES with worth past the no-wait weapons: what a dearer
 *    weapon buys is burst or a trait (tests/unit/itemBalance.test.ts);
 *  - a big hit RESTS (v19.4): an attack of 5 waits two turns or more, an
 *    attack of 6 or more waits three or more;
 *  - a big guard RESTS: guard runs to 6, and a guard past 3 waits at least a
 *    turn for every point over 3, or defence dominates the game;
 *  - a big heal RESTS (v19.4): heal runs to 6, a 5 waits four turns or more
 *    and a 6 five or more;
 *  - every mend heals slower than the best weapon hits, or turtling wins;
 *  - v20.3: every card's price is what it measurably adds to a hand, inside
 *    2x of the catalog's median value per coin (tests/unit/itemBalance.test.ts).
 */
export const ITEMS: readonly Item[] = [
  // ---- attack: damage, and how long you wait afterwards ---------------------
  // v18 raised BARE HANDS from 1 to 2 (see STRIKE_DAMAGE), so every weapon
  // here went up a point with them: at the old numbers a Wooden Club hit for
  // exactly what an empty hand did, and the cheapest item in the game was a
  // two-coin way to buy nothing.
  //
  // v19.4: BIG HITS REST (user rule: "attacks of 5 and 6 need 2-3 turn
  // cooldowns minimum"). A 5 waits two turns, a 6 or more waits three. The
  // Short Bow and the Blood Sickle stayed quick by dropping to 4: they are the
  // two weapons the mid hand cycles, and with the sickle at 5 / 2 that hand
  // swung a bare Attack every third turn and took the four-weapon stack only
  // 17.8% of the time (pin 20-40). The bow took a keen edge for the point it
  // lost, which also keeps the Frost Fan hand an answer to the stack
  // (docs/BALANCE.md part eleven).
  //
  // v20.1: nothing bought swings every turn any more (every card rests at
  // least one), so the club, tanto, dagger, kunai and whip wait one; two of
  // them alternate. The 6s and 7s rest four or five, so four of them leave a
  // gap in the cycle, and the War Hammer rests six (the user: seven was "too
  // much"). Prices follow throughput (docs/BALANCE.md part sixteen).
  // v20.7 (BALANCE part twenty-eight, the owner after night TZMB: "attack 4 every 1 turn with
  // pierce" and "heal 5 every 2 turns" are overpowered next to the free Attack 2 / Heal 1): the
  // quick 4/1 weapons keep their 4 (a 3 is barely over the free Attack: the club measured 0.54x
  // the median a coin at 3/1) but crit 3 and cost what they measure (the Kunai 4); the Iron Dagger
  // and Serpent Whip crit 3. The quick heals stay: they measure 1.0-1.15x, and every weaker version
  // distinct from the rest of the shelf measured 0.3-0.5x (a hand holds one bought heal, so cheaper
  // heals crowd each other out). Every card measures 0.7-1.45x of the
  // catalog median a coin (full sweep, the 1-coin cards swing most).
  weapon("club", "Wooden Club", 3, 4, 1, 3, "Small and quick"),
  weapon("bow", "Short Bow", 4, 5, 3, 3, "Bites often, rests long", { t: "keen" }),
  weapon("tanto", "Tanto", 4, 4, 2, 3, "Small, bites often", { t: "keen" }),
  weapon("naginata", "Naginata", 4, 5, 3, 4, "Reaches past guard", { t: "pierce", n: 1 }),
  weapon("kanabo", "Spiked Club", 4, 6, 5, 3, "Slow, solid"),
  weapon("dagger", "Iron Dagger", 4, 5, 2, 3, "Quick stabs"),
  weapon("spear", "Long Spear", 5, 6, 4, 2, "Goes through guard", { t: "pierce", n: 2 }),
  weapon("sickle", "Blood Sickle", 3, 4, 3, 4, "Heals you", { t: "drain", n: 1 }),
  weapon("katana", "Katana", 4, 6, 5, 2, "Bites often", { t: "keen" }),
  weapon("axe", "Battle Axe", 5, 7, 5, 3, "Heavy hit"),
  weapon("hammer", "War Hammer", 5, 8, 6, 2, "Huge, slow"),
  weapon("sword", "Steel Sword", 5, 6, 4, 3, "Solid hit"),
  // v17: two ranged weapons, for the look of the thing. The numbers are an
  // ordinary rung on the same ladder — nothing here has a range mechanic,
  // because a fight with two fighters in one ring has nowhere to stand back to.
  weapon("kunai", "Kunai", 4, 4, 1, 3, "Thrown, gets through", { t: "pierce", n: 1 }),
  weapon("crossbow", "Crossbow", 5, 7, 5, 2, "Slow, punches through", { t: "pierce", n: 1 }),
  // v20: PERKS ON PLAIN CARDS (user: "add more of these types of special items
  // on normal attack defend heal as well with perks"). Each is an ordinary
  // rung with a perk riding on it; prices measured in itemBalance.test.ts.
  weapon("viperfang", "Viper Fang", 6, 4, 3, 4, "Poisons on a hit", { t: "venom", n: 2 }),
  weapon("frostblade", "Frost Blade", 4, 4, 2, 3, "Slows their weapons", { t: "chill" }),
  weapon("whip", "Serpent Whip", 4, 4, 2, 3, "Stings and poisons", { t: "venom", n: 1 }),
  weapon("leechblade", "Leech Blade", 4, 4, 3, 3, "Heals you 2", { t: "drain", n: 2 }),

  // ---- defend: small guards parry, big guards soak and rest (v19.2) --------
  // v15 capped guard at 3 because a big guard with no wait was measured
  // winning 93%. The wait is the dial now, not the size: a 6 that rests four
  // turns is a read on when their big swing comes. A guard of 2 stops less
  // than most blows, so the smallest guard is now 3; with no thorns (v19.3)
  // the guard-3 shields are the cheap or quick ones, and they are the
  // marginal end of the shelf (+0.5 to +0.7 points each; docs/BALANCE.md part ten).
  //
  // v20.4 (docs/BALANCE.md part twenty-three, the owner after a real night:
  // "all the shields having plus attack or heal is kinda broken"): EVERY GUARD
  // RALLIES, AND ONLY WHEN IT STOPS A HIT. The six bracing guards (a guard that
  // also healed) were the perk that stalled bouts to the turn cap, so they
  // rally now; a rally fires only when the guard took something off a blow, so
  // a guard raised into a quiet turn is only a guard; and every guard but the
  // flimsy Paper Umbrella rests a turn longer. An earned rally is one bigger
  // than the free one was (the old bracers' rally is sized to what they
  // measure: the slow Temple Bell 5, the Turtle Shell 4), and every guard is
  // priced at what it measurably adds (1-4 coins).
  shield("umbrella", "Paper Umbrella", 2, 4, 1, "Flimsy but quick", { t: "rally", n: 2 }),
  shield("buckler", "Leather Buckler", 1, 4, 5, "Sturdy leather", { t: "rally", n: 2 }),
  // v19.2: a 3 that rested three turns was the worst guard in the game. An old
  // door is a big, clumsy thing, so it is the cheapest way to a 6 instead.
  // The buckler went from 2 / 1 to 4 / 4: it is the mid kit's shield in every
  // fight suite, and that shape is the one that held both the cheap-over-mid
  // and mid-over-strong pins.
  shield("doorplank", "Old Door", 2, 6, 6, "Big, clumsy", { t: "rally", n: 2 }),
  shield("gauntlets", "Iron Gauntlets", 2, 3, 1, "Quick block", { t: "rally", n: 3 }),
  shield("strawhat", "Straw Hat", 2, 4, 3, "Quick to raise", { t: "rally", n: 2 }),
  shield("ironshield", "Iron Shield", 2, 4, 5, "Strong guard", { t: "rally", n: 3 }),
  shield("spikeshield", "Spiked Shield", 2, 3, 4, "Block, then bash", { t: "rally", n: 4 }),
  // v19.4: MORE BIG GUARDS (user: "need higher and more quantity of like 5-6
  // heals and defenses"). Eight of the fifteen hold 5 or 6, four of them 6,
  // and the wait rule above still prices every one: a 6 rests three turns or
  // more. The Tower Shield (3 / 4) and the Iron Helmet (4 / 3) grew into 5s;
  // the Great Shield, the Samurai Armor and the Temple Bell into 6s.
  shield("towershield", "Tower Shield", 3, 5, 4, "Tall and strong", { t: "rally", n: 3 }),
  shield("oakshield", "Oak Shield", 3, 4, 3, "Sturdy wood", { t: "rally", n: 3 }),
  shield("helmet", "Iron Helmet", 2, 5, 5, "Hard to crack", { t: "rally", n: 3 }),
  shield("armor", "Samurai Armor", 3, 6, 6, "Heavy armor", { t: "rally", n: 3 }),
  shield("ricesack", "Rice Sack", 1, 5, 6, "Soaks a big hit", { t: "rally", n: 2 }),
  shield("greatshield", "Great Shield", 3, 6, 5, "Stops nearly anything", { t: "rally", n: 2 }),
  shield("templebell", "Temple Bell", 4, 6, 6, "Hide, then ring it", { t: "rally", n: 4 }),
  shield("crate", "Wooden Crate", 3, 5, 6, "Duck behind it", { t: "rally", n: 3 }),
  // v20 perks: a guard still never hits back, but a hit it stops sets up your
  // next swing (v20.4: these three used to heal you instead).
  shield("bambooguard", "Bamboo Guard", 2, 4, 2, "Bend, then strike", { t: "rally", n: 2 }),
  shield("warfan", "War Fan", 2, 4, 4, "Block, then hit harder", { t: "rally", n: 3 }),
  shield("turtleshell", "Turtle Shell", 2, 5, 5, "Hide, then strike", { t: "rally", n: 2 }),

  // ---- heal: always BELOW the damage tempo, or turtling wins ----------------
  // v19.2 took heals to 5; v19.4 takes them to 6 (the user's "higher and more
  // quantity"): seven of the fifteen heal 5 or 6, three of them 6. What keeps
  // a big heal fair is the wait: a 5 rests four turns or more, a 6 five or
  // more. Measured on the Medicine Box (docs/BALANCE.md part eleven), a 6
  // that rests one is THE answer (26.5 points, and a mirror of the mid hand
  // carrying it runs 12 turns); at two to four it buys 16 points, the most on
  // the shelf, and the mirror runs 8; at five it is 13.9 and 7. v19.2's "every 5 waits five" came
  // from the one-of-each era, when a 5 / 4 tipped the best kit over its cap;
  // the best hand is a weapon stack now, and a 5 / 4 beside it measures 72.7%
  // against the mid hand. A heal of 2 measured below zero (the policy mends
  // only when low, and 2 back then is a wasted turn), so the smallest heal was
  // 3. A cleansing heal costs a coin more than the same heal without it.
  // v20.1: every bought card rests at least a turn, and a heal of 3 resting
  // one (the old Sake Gourd, 1.5 a turn) out-healed the quickest weapon's
  // tempo (the Short Bow, also 1.5), so the gourd is a 2 resting one: in the
  // six-slot hand it measures +4.8 over the free Heal (docs/BALANCE.md part
  // sixteen).
  mend("greentea", "Green Tea", 2, 5, 3, "Clears poison", { t: "cleanse" }),
  mend("dango", "Dango", 2, 4, 2, "Slow snack", { t: "regen", n: 1 }),
  mend("riceball", "Rice Ball", 1, 5, 6, "Big filling snack"),
  mend("bandages", "Bandages", 2, 4, 1, "Steady heal", { t: "regen", n: 1 }),
  mend("misosoup", "Miso Soup", 2, 5, 3, "Big, slow heal"),
  mend("salve", "Healing Salve", 2, 4, 3, "Good heal", { t: "regen", n: 1 }),
  mend("herbs", "Herb Pouch", 2, 5, 4, "Herbs, clears poison", { t: "cleanse" }),
  mend("sake", "Sake Gourd", 2, 3, 1, "Quick sips", { t: "regen", n: 2 }),
  mend("peach", "Peach", 2, 5, 2, "Sweet, quick heal"),
  mend("noodles", "Hot Noodles", 3, 6, 6, "Big, slow meal"),
  mend("medbox", "Medicine Box", 3, 6, 5, "Biggest heal"),
  mend("gingertea", "Ginger Tea", 2, 5, 2, "Warm, clears poison", { t: "cleanse" }),
  mend("ginseng", "Ginseng Root", 2, 6, 6, "Big heal, clears poison", { t: "cleanse" }),
  mend("sweetpotato", "Sweet Potato", 2, 5, 4, "Warm and filling"),
  mend("honeypot", "Honey Pot", 2, 5, 5, "Sweet, clears poison", { t: "cleanse" }),
  // v20 perks: heals that keep healing, or hold a blow off while you eat.
  mend("plumwine", "Plum Wine", 2, 3, 3, "Heals over time", { t: "regen", n: 2 }),
  mend("onsenegg", "Onsen Egg", 4, 4, 3, "Heals and blocks", { t: "ward", n: 2 }),
  mend("lotustea", "Lotus Tea", 2, 4, 5, "Long, slow heal", { t: "regen", n: 2 }),

  // ---- ability: ONE USE, and it acts on the turn it is played (v20.3) -------
  // v18: an ability burns, and playing it is the turn. v20.3: it does its
  // work THAT turn (the user: "abilities should ideally mostly take place in
  // the turn itself"): Smoke Bomb makes every attack on you miss, Mirror Charm
  // sends a hit on you back whole and you take none, Whetstone swings your
  // best READY weapon for 4 more (v20.5), Focus Herb plays your longest-resting card, Second
  // Wind readies everything and heals, Loaded Dice throw a Lucky Roll twice.
  // Only the ones whose point is lasting last (poison, armor, the War Horn,
  // the Hex Doll's two turns, frozen weapons, the Lucky Charm's insurance).
  ability("focusherb", "Focus Herb", 2, "focus", 0, "Replay a resting card"),
  ability("secondwind", "Second Wind", 2, "second-wind", 0, "Ready all, heal"),
  // v19.3: the fan freezes EVERY weapon they carry, and with four free slots
  // that can be three or four of them. Next to three weapons it measured 18.6
  // points at 4 coins, 3.8x the shelf's value per coin; 8 is inside the 2x band.
  ability("frostfan", "Frost Fan", 1, "frost", 0, "Hit, then freeze them"),
  ability("mirrorcharm", "Mirror Charm", 6, "mirror", 0, "Send their hit back"),
  ability("luckydie", "Loaded Dice", 3, "loaded-die", 0, "Lucky Roll, twice"),
  ability("ironvow", "Iron Vow", 2, "oath", 0, "Tougher for 3 turns"),
  ability("whetstone", "Whetstone", 3, "whetstone", 0, "Big hit, weapon rests"),
  ability("smokebomb", "Smoke Bomb", 3, "smoke", 0, "They miss this turn"),
  ability("luckycharm", "Lucky Charm", 4, "iron-will", 0, "Survive a killing blow"),
  ability("oxcharm", "Ox Charm", 6, "ox", 0, `+${ABILITY_BASE.ox} health all fight`),
  ability("warhorn", "War Horn", 2, "battle-cry", 0, "Hit harder all fight"),
  ability("hexdoll", "Hex Doll", 1, "hex", 0, "Weaken their hits"),
  ability("firecracker", "Firecracker", 3, "firecracker", 0, "Damage right now"),
  ability("poisonvial", "Poison Vial", 1, "poison", 0, "Slow damage"),
];

/**
 * v20.5: THE THREE DEFAULT MOVES, as card faces. Every fighter always has
 * them, outside the hand; nobody owns, buys or slots them (`legalHand` and
 * `normalizeLoadout` drop them). They exist as items only so the phone's
 * default buttons, the TV's move card and the "i" sheet draw them like any
 * card. Kept OUT of `ITEMS` (the market's catalog) and out of every collection.
 */
export const DEFAULT_CARD_IDS = ["base-attack", "base-defend", "base-heal"] as const;
export type DefaultCardId = (typeof DEFAULT_CARD_IDS)[number];
export const DEFAULT_CARDS: readonly Item[] = [
  {
    id: "base-attack",
    name: "Attack",
    slot: "weapon",
    price: 0,
    value: STRIKE_DAMAGE,
    cooldown: 0,
    base: "strike",
    short: "Always yours",
    text: `Always yours: hits for ${STRIKE_DAMAGE}, every turn. No roll.`,
  },
  {
    id: "base-defend",
    name: "Defend",
    slot: "shield",
    price: 0,
    value: GUARD_VALUE,
    cooldown: 0,
    base: "guard",
    short: "Always yours",
    text: `Always yours: holds off ${GUARD_VALUE}, every turn.`,
  },
  {
    id: "base-heal",
    name: "Heal",
    slot: "mend",
    price: 0,
    value: TEND_HEAL,
    cooldown: 0,
    base: "tend",
    short: "Always yours",
    text: `Always yours: heals ${TEND_HEAL}, every turn.`,
  },
];

/** Is this one of the three default moves (never in a hand; v20.5)? */
export function isDefaultCard(id: string | null | undefined): boolean {
  return typeof id === "string" && (DEFAULT_CARD_IDS as readonly string[]).includes(id);
}

/**
 * v20: the base cards everybody owns and nobody can buy. v20.5: only the
 * Lucky Roll is left, and it is a DEFAULT too (the owner): every fighter can
 * throw it once a bout, outside the hand, so it takes no ability slot. This is
 * its card face; Attack, Defend and Heal are the default moves above.
 */
export const BASE_CARD_IDS = ["base-luck"] as const;
/** v20.5: the Lucky Roll's card face, a default every fighter has once a bout. */
export const LUCKY_ROLL_ID = "base-luck";
export type BaseCardId = (typeof BASE_CARD_IDS)[number];
export const BASE_CARDS: readonly Item[] = [
  {
    id: "base-luck",
    name: "Lucky Roll",
    slot: "special",
    price: 0,
    value: 0,
    cooldown: 0,
    special: "gamble",
    base: "gamble",
    short: "Hits them, or you",
    text: SPECIAL_TEXT.gamble,
  },
];

const BY_ID = new Map([...ITEMS, ...BASE_CARDS, ...DEFAULT_CARDS].map((i) => [i.id, i]));

/** Is this a card nobody buys: the Lucky Roll, or one of the default moves? */
export function isBaseCard(id: string | null | undefined): boolean {
  return (typeof id === "string" && (BASE_CARD_IDS as readonly string[]).includes(id)) || isDefaultCard(id);
}

export function getItem(id: string): Item | null {
  return BY_ID.get(id) ?? null;
}

/** The kind a player sees: attack, defend, heal or ability. */
export function itemKind(item: Item): ItemKind {
  return KIND_OF_SLOT[item.slot];
}

/**
 * Turn what someone carries into what they can DO in a fight.
 *
 * This is the only seam between the catalog and lib/battle: the engine never
 * sees a price or a name it has to parse. `cards[i]` is slot i (null when the
 * slot is empty), so a move that names a slot names the same card everywhere.
 */
export function toBattleKit(loadout: Loadout): BattleKit {
  // Laid out as six slots, so `cards[i]` is hand index i on every surface.
  const ids = normalizeLoadout(loadout);
  // v20.5: the Lucky Roll is every fighter's, outside the hand (the engine's
  // Attack, Defend and Heal need no entry: they are always legal). Only
  // bought cards are slot cards.
  const base: BaseAction[] = ["gamble"];
  const cards = ids.map((id): KitCard | null => {
    const item = id ? getItem(id) : null;
    if (!item || item.base) return null;
    return {
      id: item.id,
      name: item.name,
      kind: item.slot,
      value: item.value,
      cooldown: item.cooldown,
      traits: item.trait ? [item.trait] : [],
      ...(item.special ? { effect: item.special } : {}),
      ...(item.crit !== undefined ? { crit: item.crit } : {}),
    };
  });
  return { cards, base };
}

// ---- v20: the collection and the battle hand --------------------------------

/**
 * What everybody can fight with before buying anything: an empty hand (v20.5:
 * the defaults, Attack, Defend, Heal and the Lucky Roll, are always there,
 * outside the hand).
 */
export function baseHand(): Loadout {
  return emptyLoadout();
}

/** A stored or received collection, cleaned: known, bought (never base) ids, each once. */
export function normalizeCollection(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id !== "string" || isBaseCard(id) || !getItem(id) || out.includes(id)) continue;
    out.push(id);
  }
  return out;
}

/**
 * The hand the AI would fight with, and the hand a phone offers first: the
 * best four cards and the best two abilities this player owns, by measured
 * worth.
 *
 * Price IS measured worth (every price in the catalog is fitted against what
 * the card buys in a fight, tests/unit/itemBalance.test.ts), so the dearest
 * cards go in first, with a cap per kind. v20.5 (docs/BALANCE.md part
 * twenty-six): AT MOST ONE bought guard and ONE bought heal. Defend 1 and
 * Heal 1 are always there now, and the AI's hands that stacked two guards and
 * two heals beside one weapon ran 19% of their fights to the turn cap (2% with
 * this cap). Short of four bought cards a slot stays empty (the defaults need
 * none). The two ability slots take the dearest bought abilities (v20.5: the
 * Lucky Roll is a default now, outside the hand).
 */
const HAND_KIND_CAP: Record<ItemSlot, number> = { weapon: 3, shield: 1, mend: 1, special: ABILITY_SLOTS };
export function bestHand(collection: readonly string[] | null | undefined): Loadout {
  const bought = normalizeCollection(collection)
    .map((id) => getItem(id)!)
    .sort((a, b) => b.price - a.price || (a.id < b.id ? -1 : 1));
  const cards: Item[] = [];
  const abilities: Item[] = [];
  const count = (slot: ItemSlot) => cards.filter((i) => i.slot === slot).length;
  for (const item of bought) {
    if (isAbilityItem(item)) {
      if (abilities.length < ABILITY_SLOTS) abilities.push(item);
    } else if (cards.length < CARD_SLOTS && count(item.slot) < HAND_KIND_CAP[item.slot]) {
      cards.push(item);
    }
  }
  // v20.3 kept the base Attack in a hand with fewer than two weapons (one-
  // weapon hands with no Attack stalled to the cap); v20.5 makes Attack,
  // Defend and Heal default moves every fighter always has, so a slot short
  // of a bought card simply stays empty.
  const hand = emptyLoadout();
  cards.forEach((c, i) => (hand[i] = c.id));
  abilities.forEach((a, i) => (hand[CARD_SLOTS + i] = a.id));
  return hand;
}

/**
 * A hand from a phone, made legal rather than refused: up to four cards in
 * slots 0-3 and up to two abilities in slots 4-5, each one this player owns,
 * none twice. Anything unknown, unowned, repeated or in the wrong section is
 * moved or dropped, and an empty slot is topped up from `bestHand`, so nobody
 * fights short of what they own (and the defaults are always there besides).
 */
export function legalHand(raw: unknown, collection: readonly string[] | null | undefined): Loadout {
  const owned = new Set(normalizeCollection(collection));
  const list = Array.isArray(raw) ? raw : [];
  const mine = list.map((id) => (typeof id === "string" && owned.has(id) ? id : null));
  const out = layOut(mine, mine.length === LOADOUT_SLOTS);
  const top = bestHand(collection).filter((id): id is string => id !== null);
  for (const id of top) {
    if (out.includes(id)) continue;
    const slot = freeSlot(out, id);
    if (slot >= 0) out[slot] = id;
  }
  return out;
}

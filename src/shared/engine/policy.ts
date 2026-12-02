// Lifted from ukiyo@27cfd27 (policy.ts); diverges from Ukiyo on purpose (levels, Gilding, online duels).
/**
 * How a fighter decides, when a person is not deciding for them.
 *
 * Two callers, and they must be the SAME code or the odds lie: the AI players
 * fighting in the ring, and the simulation that prices a matchup before anyone
 * bets on it. If the odds engine modeled a different player from the one who
 * actually fights, the board would be quoting a game nobody is playing.
 *
 * Pure and seeded. `temperature` is how loose the play is — 0 is the best
 * single option every time, higher mixes. It is never 0 in practice: a
 * deterministic policy against a deterministic policy is not a game, it is a
 * lookup, and it was measured turning a 50/50 mirror into a 100% double-KO.
 *
 * v19.3: a fighter carries up to four bought cards, any kind in any slot. Each
 * card is scored by its KIND (a weapon by what it lands, a shield by what it
 * actually stops, a mend by what it can put back, an ability as before), and
 * wherever a rule used to read "their weapon" it now reads the weapon that
 * matters: their best one, or their best READY one when only a ready swing
 * can hurt you this turn.
 */

import type { Rng } from "./rng";
import {
  abilityValue,
  BATTLE_CRY_BONUS,
  blowFor,
  critOf,
  effectN,
  GLANCE_ROLL,
  GLANCE_SHARE,
  hasTrait,
  HEX_REDUCTION,
  HEX_TURNS,
  KEEN_BITE_FROM,
  BITE_ROLL,
  LUCKY_DIE_FACES,
  LUCKY_DIE_TABLE,
  REGEN_PER_TURN,
  luckyFace,
  OATH_TURNS,
  TEND_HEAL,
  traitN,
  focusSlot,
  whetstoneSlot,
  hasEffect,
  GUARD_VALUE,
  STRIKE_DAMAGE,
  holdsPassive,
  strikeDamage,
  abilityOf,
  cardAt,
  cardReady,
  legalActions,
  resolveTurn,
  type BattleAction,
  type FighterState,
  type KitCard,
  type SpecialId,
} from "./turns";

/**
 * What the Lucky Roll is worth on average (v20): the table is -12 to +12 and
 * sums to zero, so a plain roll is worth NOTHING on average. It is a swing,
 * and a swing is only worth taking when you need one: see `luckyScore`.
 */
export const LUCKY_DIE_EV = LUCKY_DIE_TABLE.reduce((s, d) => s + d, 0) / LUCKY_DIE_FACES;

/** The better of two rolls, on average (what a Loaded Dice throws). */
export const LOADED_DIE_EV = [1, 2, 3, 4, 5, 6].reduce(
  (s, k) => s + ((2 * k - 1) / 36) * luckyFace(k),
  0,
);

/**
 * What throwing the Lucky Roll is worth RIGHT NOW. Every face is weighed by
 * what it does to the fight rather than its raw number: a face that finishes
 * them is worth a lot more than its damage, and a face that finishes YOU costs
 * a lot more.
 *
 * Then the two things that decide whether a gamble is worth a turn (v20,
 * measured). It COSTS the turn, about a bare Attack, so on average it is a
 * loss: scored the first way (a flat bonus for being behind on health) the
 * policy threw it in two bouts of three and lost four points of win rate for
 * it. And it is only worth that turn when you are LOSING THE RACE: the turns
 * you need to put them down, against the turns they need for you, at the
 * biggest swing each side carries. Behind by more than a couple of turns, the
 * swing is the way back. Scored this way it is thrown in about one bare
 * mirror in twenty, and the hand that can throw it does no worse than one that
 * cannot (docs/BALANCE.md part sixteen).
 */
const LUCKY_LETHAL = 10;
const LUCKY_SELF_LETHAL = 14;
const LUCKY_TURN_COST = STRIKE_DAMAGE;

/**
 * Can a hit of `dmg` finish `f` this turn? v20.5: not while they hold an
 * unburnt Lucky Charm (a passive that leaves them on 1), so a finishing blow
 * into a charm is scored as the damage alone.
 */
function finishes(f: FighterState, dmg: number): boolean {
  return dmg >= f.hp && !holdsPassive(f, "iron-will");
}

export function luckyScore(f: FighterState, foe: FighterState, loaded = false): number {
  let total = 0;
  for (let k = 1; k <= LUCKY_DIE_FACES; k++) {
    const p = loaded ? (2 * k - 1) / 36 : 1 / LUCKY_DIE_FACES;
    const face = luckyFace(k);
    let v = face;
    if (face > 0 && finishes(foe, face)) v += LUCKY_LETHAL;
    if (face < 0 && finishes(f, -face)) v -= LUCKY_SELF_LETHAL;
    total += p * v;
  }
  // The race, in turns: what each side needs to finish the other at about
  // three quarters of its biggest face (a glance, a guard, a resting card).
  const mine = Math.max(STRIKE_DAMAGE, bestFace(f, false, STRIKE_DAMAGE) * 0.75);
  const theirs = Math.max(STRIKE_DAMAGE, bestFace(foe, false, STRIKE_DAMAGE) * 0.75);
  const deficit = foe.hp / mine - f.hp / theirs;
  return total + Math.max(0, deficit) - LUCKY_TURN_COST;
}

/**
 * How often the other fighter is holding something up when a swing arrives.
 * Measured off this same policy rather than guessed: a geared fighter guards on
 * roughly one turn in four. It only prices PIERCE, which is worth nothing on
 * the other three.
 */
const GUARD_RATE = 0.25;

/** Lasting damage bonus already riding on this fighter (the War Horn, a rally). */
function damageBonusOf(f: FighterState): number {
  let b = 0;
  b += effectN(f, "battle-cry", BATTLE_CRY_BONUS);
  b += f.rally ?? 0;
  return b;
}

/** The chance a swing of this weapon crits (a 6, or a 5 and a 6 on a keen edge). */
function critChance(w: KitCard): number {
  return (BITE_ROLL - (hasTrait(w, "keen") ? KEEN_BITE_FROM : BITE_ROLL) + 1) / 6;
}

/** A twin's second blow, on average: n, or half of it on a 1. */
function twinWorth(n: number): number {
  return n > 0 ? (n * 5 + Math.floor(n * GLANCE_SHARE)) / 6 : 0;
}

/**
 * Ukiyo Duels: rough worths for the Gilded perks, in damage-equivalent, so the
 * AI plays a Gilded card for what it does. Rough on purpose, like the v20 perk
 * prices above; the sims (tests/sim) are what check them.
 *  - FLOW_WORTH: a turn less rest after a crit, about a share of a swing over the Attack.
 *  - ECHO_SHARE / SURGE_SHARE: a rally is worth most of its n (the next hit may glance or be held).
 *  - SUNDER_GUARD: the guard a crit walks through when they are holding one (a shield is 2 to 6).
 *  - THORNS_SHARE: thorns land only when the guard holds part of a swing that comes.
 *  - TOLL_SHARE: a turn more rest on their card, about half a swing's edge.
 */
const FLOW_WORTH = 0.8;
const ECHO_SHARE = 0.7;
const SURGE_SHARE = 0.7;
const SUNDER_GUARD = 3;
const THORNS_SHARE = 0.9;
const TOLL_SHARE = 0.5;

/**
 * What a turn of rest costs a weapon, in damage (v20). A four-card hand can be
 * four weapons, and with nothing to decide but the ORDER the greedy policy
 * swung the biggest one first, parked its longest wait at the front, and lost
 * to a player picking at random (46%). Swinging the one that comes back
 * sooner first is worth more over a six-turn bout; at 0.3 a turn the policy
 * is back to even on that hand, and a big weapon still beats a quick one
 * (a War Hammer, 8 resting 7, still scores over an Iron Dagger, 4 every turn).
 */
const REST_COST = 0.3;

/** Poison's tick, as the policy prices venom and the Poison Vial. */
const POISON_TICK = 1;

/** Every weapon card this fighter carries (`ready`: only the ones off their wait). */
function weaponsOf(f: FighterState, ready: boolean): KitCard[] {
  const out: KitCard[] = [];
  f.kit.cards.forEach((card, slot) => {
    if (card?.kind === "weapon" && (!ready || cardReady(f, slot))) out.push(card);
  });
  return out;
}

/** The biggest face among this fighter's weapons, or `fallback` with none. */
function bestFace(f: FighterState, ready: boolean, fallback: number): number {
  const faces = weaponsOf(f, ready).map((w) => w.value);
  return faces.length > 0 ? Math.max(...faces) : fallback;
}

/**
 * What a guard of `g` can expect to STOP of the hardest thing the other fighter
 * can throw right now, roll by roll.
 *
 * The Lucky Roll counts. It used to not, and a bare fighter therefore read as a
 * one-damage threat nobody ever bothered guarding — which is the whole of what
 * a fighter with no weapon actually throws.
 *
 * v19.3: this is the average of min(guard, blow) over the die, not min(guard,
 * average blow). While a guard hit back the difference hid inside the riposte;
 * without it, a big guard read the Lucky Roll as an 8.5 it could stop whole,
 * when its 6 goes through any guard and its 1 throws nothing, and the policy
 * raised shields on turns it should have swung. Every shield measured worse
 * than carrying none. With four slots it is the worst of every READY weapon
 * they hold, since any one of them may be the one that comes.
 */
function expectedStop(g: number, foe: FighterState): number {
  const bonus = damageBonusOf(foe);
  const strike = Math.min(g, strikeDamage(foe));
  let weapon = 0;
  for (const w of weaponsOf(foe, true)) {
    const held = Math.max(0, g - traitN(w, "pierce"));
    const base = w.value + bonus;
    const sunder = hasTrait(w, "sunder");
    let stop = 0;
    for (let roll = 1; roll <= 6; roll++) {
      const blow = blowFor(w, base, roll);
      // Gilded sunder: a crit walks through the guard, so it stops none of it.
      if (sunder && blow > base) continue;
      stop += Math.min(held, blow) / 6;
    }
    // Gilded twin: the guard meets the second blow too.
    const twin = traitN(w, "twin");
    if (twin > 0) stop += (Math.min(held, twin) * 5 + Math.min(held, Math.floor(twin * GLANCE_SHARE))) / 6;
    weapon = Math.max(weapon, stop);
  }
  // v20: the Lucky Roll is not a blow, so no guard stops any of it. v20.5:
  // the default Attack is always there.
  return Math.max(strike, weapon);
}

/** What one swing of this weapon card is worth, in damage (`extra`: a Whetstone's bonus). */
function weaponWorth(f: FighterState, w: KitCard, extra = 0): number {
  // One roll in six glances for half (rounded down); the rest land whole.
  const face = w.value + extra;
  let worth = (face * 5 + Math.floor(face * GLANCE_SHARE)) / 6;
  // A keen edge bites on one more face; a piercing one only gains when they
  // are actually guarding; a draining one pays back whenever it lands.
  // v20.5: every weapon's crit is its own, on a 6 (a keen edge: a 5 too).
  worth += (critOf(w) * (hasTrait(w, "keen") ? 2 : 1)) / 6;
  const crit = critChance(w);
  worth += traitN(w, "pierce") * GUARD_RATE;
  worth += traitN(w, "drain") * (5 / 6) * (f.hp < f.maxHp ? 0.9 : 0.2);
  // v20: venom is a tick a turn for n turns (unless they are already poisoned
  // for that long); chill costs them a turn on every weapon they hold.
  worth += traitN(w, "venom") * POISON_TICK * (5 / 6) * 0.8;
  if (hasTrait(w, "chill")) worth += (5 / 6) * 0.9;
  // Ukiyo Duels: the Gilded weapon perks.
  if (hasTrait(w, "flow") && w.cooldown > 1) worth += crit * FLOW_WORTH;
  worth += traitN(w, "echo") * crit * ECHO_SHARE;
  if (hasTrait(w, "sunder")) worth += crit * GUARD_RATE * SUNDER_GUARD;
  worth += twinWorth(traitN(w, "twin"));
  return worth;
}

/**
 * The chance this swing finishes them, over the six faces of the die (v20).
 * The Lucky Roll is scored with what finishing them is worth, so a swing that
 * can finish them has to be as well, or the policy reached past a killing
 * blow for the Loaded Dice (measured: carrying them cost 23 points).
 */
function finishChance(f: FighterState, foe: FighterState, w: KitCard, extra = 0): number {
  if (holdsPassive(foe, "iron-will")) return 0;
  const base = w.value + damageBonusOf(f) + extra;
  // Gilded twin: the second blow lands too (on its own roll: a 1 glances).
  const twin = traitN(w, "twin");
  const seconds = twin > 0 ? [Math.floor(twin * GLANCE_SHARE), twin, twin, twin, twin, twin] : [0];
  let n = 0;
  for (let roll = 1; roll <= 6; roll++) {
    const blow = blowFor(w, base, roll);
    for (const second of seconds) if (blow + second >= foe.hp) n += 1 / seconds.length;
  }
  return n / 6;
}

/** Score every legal action; higher is better. Exported for the odds engine. */
export function scoreAction(f: FighterState, foe: FighterState, a: BattleAction): number {
  switch (a.kind) {
    case "strike": {
      // v20.5: the default Attack, always there, with your bonuses on it.
      const dmg = strikeDamage(f);
      return dmg + (finishes(foe, dmg) ? LUCKY_LETHAL : 0);
    }
    case "gamble":
      // v20: a pure swing, worth taking when it can end it or when behind.
      return luckyScore(f, foe);
    case "tend":
      // Bare first aid, and worth EXACTLY NOTHING at full health: the heal is
      // capped, so the turn buys no hit points at all and hands them a free
      // swing. It used to score a fifth of a point there, which is inside the
      // policy's own noise and had it patching itself up untouched.
      // v20: scored like every mend, nearly nothing until you are low. At 0.9
      // whenever scratched it was close enough to a bare Attack (2) for the
      // noise to pick it about one turn in five, and with the base cards in
      // the hand that made carrying Heal measurably worse than carrying a dead
      // card (docs/BALANCE.md part sixteen).
      return healScore(f, TEND_HEAL);
    case "guard":
      // An Iron Vow's armor holds on every blow, guarding or not, so it adds
      // nothing to the CHOICE of guarding (v19.3: armor, not a guard bonus).
      // Worth what it actually stops, and nothing more: since v19.3 a guard
      // never hits back, so stopping a blow dead is worth the blow and no more.
      return expectedStop(GUARD_VALUE, foe) * 0.85;
    case "card": {
      const card = cardAt(f, a.slot);
      if (!card) return 0;
      if (card.kind === "special") {
        // Playing what you bought COSTS the turn, so it has to beat swinging.
        const id = abilityOf(f, a);
        if (id === null) return 0;
        // Gilded: a surging ability also leaves a rally, a warding one also holds.
        const ward = traitN(card, "ward");
        return (
          specialValue(f, foe, id) +
          traitN(card, "surge") * SURGE_SHARE +
          (ward > 0 ? expectedStop(ward, foe) * 0.85 : 0)
        );
      }
      return cardScore(f, foe, card);
    }
  }
}

/**
 * What playing this weapon, shield or mend is worth right now, ready or not
 * (v20.3: Focus Herb and Whetstone play a card that may be resting, so they
 * score it the same way). `extra` is a Whetstone's bonus on a swing.
 */
function cardScore(f: FighterState, foe: FighterState, card: KitCard, extra = 0): number {
  switch (card.kind) {
    case "weapon":
      // v20: a swing also costs the turns the card then rests, so with
      // several weapons ready the one that comes back sooner goes first.
      return (
        weaponWorth(f, card, extra) - REST_COST * card.cooldown + finishChance(f, foe, card, extra) * LUCKY_LETHAL
      );
    case "shield": {
      // v20 perks: a rallying shield sets up the next hit. v20.4: only when it
      // stops a blow, so it is worth the rally only as often as they swing
      // into it, and nothing against a fighter with nothing to stop.
      const g = card.value + extra;
      const stop = expectedStop(g, foe);
      const rally = stop > 0 ? traitN(card, "rally") * 0.7 * ATTACK_RATE : 0;
      // Gilded thorns hurt whoever swings into it; toll rests their card on a whole block.
      const thorns = stop > 0 ? traitN(card, "thorns") * ATTACK_RATE * THORNS_SHARE : 0;
      const toll = traitN(card, "toll") * TOLL_SHARE * ATTACK_RATE * fullBlockChance(g, foe);
      return stop * 0.85 + rally + thorns + toll;
    }
    case "mend": {
      // A cleansing mend is also worth every poison tick it cancels.
      const poison = f.effects.find((e) => e.from === "poison");
      const cleansed = hasTrait(card, "cleanse") && poison ? Math.max(0, poison.turns) : 0;
      // Only ever worth the hit points it can ACTUALLY put back: mending at
      // full health buys nothing and hands them a free swing (`healScore`).
      // v20: regen is a point a turn for n turns; a ward holds a blow off
      // while you eat.
      const regen = traitN(card, "regen") * REGEN_PER_TURN * (f.hp < f.maxHp - card.value ? 0.7 : 0.2);
      const wardN = traitN(card, "ward");
      const ward = wardN > 0 ? expectedStop(wardN, foe) * 0.85 : 0;
      return healScore(f, card.value + extra) + cleansed + regen + ward;
    }
    case "special":
      return 0;
  }
}

/**
 * What one turn of a bought card is worth over the default move of its kind
 * (v20.5: Attack 2, Defend 1 and Heal 1 are always there, so a card is worth
 * only its edge over them). Rough on purpose: it prices Smoke Bomb's readying
 * and Frost Fan's ice, not a choice between cards.
 */
function edgeOverDefault(f: FighterState, card: KitCard): number {
  switch (card.kind) {
    case "weapon":
      return Math.max(0, weaponWorth(f, card) - STRIKE_DAMAGE);
    case "shield":
      return Math.max(0, card.value - GUARD_VALUE) * 0.5 + traitN(card, "rally") * 0.3;
    case "mend":
      return Math.max(0, card.value - TEND_HEAL) * (f.hp < f.maxHp * 0.6 ? 0.7 : 0.2);
    default:
      return 0;
  }
}

/**
 * Smoke Bomb's second half (v20.5): every resting card comes `n` turns closer.
 * A card that would be ready next turn anyway gains nothing; one resting longer
 * gains a share of a turn of its edge.
 */
function readiedWorth(f: FighterState, n: number): number {
  let v = 0;
  f.kit.cards.forEach((card, i) => {
    if (!card || card.kind === "special") return;
    const wait = f.cooldowns[i] ?? 0;
    if (wait >= 2) v += edgeOverDefault(f, card) * Math.min(n, wait - 1) * 0.45;
  });
  return v;
}

/**
 * Frost Fan (v20.5): what their best card that would be ready NEXT turn is
 * worth over its default move. Their move this turn plays out, so only a card
 * resting one turn or less now can be the one the ice takes.
 */
function frozenWorth(foe: FighterState): number {
  let best = 0;
  foe.kit.cards.forEach((card, i) => {
    if (!card || card.kind === "special") return;
    if ((foe.cooldowns[i] ?? 0) <= 1) best = Math.max(best, edgeOverDefault(foe, card));
  });
  return best * 0.9;
}

/**
 * Frost Fan's best moment (v20.5): your best weapon is ready next turn and its
 * usual blow would finish them, and they hold a bought guard or heal that the
 * ice would keep out of the way.
 */
function frostFinish(f: FighterState, foe: FighterState): number {
  const answers = foe.kit.cards.some((c) => c?.kind === "shield" || c?.kind === "mend");
  if (!answers || holdsPassive(foe, "iron-will")) return 0;
  let blow = strikeDamage(f);
  f.kit.cards.forEach((card, i) => {
    if (card?.kind === "weapon" && (f.cooldowns[i] ?? 0) <= 1) blow = Math.max(blow, card.value + damageBonusOf(f));
  });
  return blow >= foe.hp ? LUCKY_LETHAL * 0.4 : 0;
}

/** A heal of `amount`, scored like every mend: nearly nothing until you are low. */
function healScore(f: FighterState, amount: number): number {
  const room = Math.max(0, Math.min(amount, f.maxHp - f.hp));
  return f.hp <= amount + 4 ? room * 0.9 : room * 0.2;
}

/**
 * How often the other fighter actually swings when a weapon of theirs is
 * ready (measured off this policy: they guard or mend about one turn in four).
 */
const ATTACK_RATE = 0.75;

/**
 * What the other fighter can land on you THIS turn if they attack (v20.3:
 * Smoke Bomb and Mirror Charm act on the turn they are played, so they are
 * worth what is coming NOW): the average and the biggest blow of their best
 * READY weapon, or their Attack.
 */
function threatNow(foe: FighterState): { expected: number; max: number } {
  const bonus = damageBonusOf(foe);
  let expected = 0;
  let max = 0;
  for (const w of weaponsOf(foe, true)) {
    const base = w.value + bonus;
    // Gilded twin: the second blow comes with the first.
    const twin = traitN(w, "twin");
    let e = twinWorth(twin);
    for (let roll = 1; roll <= 6; roll++) {
      const blow = blowFor(w, base, roll);
      e += blow / 6;
      max = Math.max(max, blow + twin);
    }
    expected = Math.max(expected, e);
  }
  // v20.5: the default Attack is always there.
  {
    const s = strikeDamage(foe);
    expected = Math.max(expected, s);
    max = Math.max(max, s);
  }
  if (hasEffect(foe, "hex")) {
    const hex = effectN(foe, "hex", HEX_REDUCTION);
    expected = Math.max(0, expected - hex);
    max = Math.max(0, max - hex);
  }
  return { expected, max };
}

/**
 * Gilded toll: how likely a guard of `g` blocks their swing WHOLE, over the
 * die, for their biggest ready weapon (their Attack with none ready).
 */
function fullBlockChance(g: number, foe: FighterState): number {
  const bonus = damageBonusOf(foe);
  let worst: KitCard | null = null;
  for (const w of weaponsOf(foe, true)) if (!worst || w.value > worst.value) worst = w;
  if (!worst) return strikeDamage(foe) <= g ? 1 : 0;
  const held = Math.max(0, g - traitN(worst, "pierce"));
  let n = 0;
  for (let roll = 1; roll <= 6; roll++) {
    const blow = blowFor(worst, worst.value + bonus, roll);
    if (blow <= held && (roll === GLANCE_ROLL || traitN(worst, "twin") === 0)) n++;
  }
  return n / 6;
}

/**
 * What keeping a one-shot for a later turn is worth, roughly (v20.3): Focus
 * Herb and Whetstone play a card NOW, and a card that is merely as good as
 * what is ready is not worth burning them on.
 */
const ONE_SHOT_HOLD = 1;

/**
 * v20.5: a frozen card is DELAYED a turn, not lost (it is ready again the turn
 * after), so the ice is worth only part of the card's edge: the rest of the
 * fight still gets the swing. Measured against the lab, not guessed past it.
 */
const FROST_DELAY = 0.3;

/**
 * What a one-shot is worth RIGHT NOW, in damage-equivalent.
 *
 * Scoring every special at one flat number was measured making seven of the ten
 * a negative-value purchase: the AI would burn a Focus Herb against a
 * zero-cooldown dagger, where it clears nothing at all. What a charm is worth
 * depends entirely on the state it is played into.
 */
export function specialValue(f: FighterState, foe: FighterState, id: SpecialId): number {
  const hurt = f.hp / f.maxHp;
  // v20: the Lucky Roll averages nothing now, so the old yardstick (an
  // ability was worth what it beat the Roll by) priced every turn-skipping
  // card far too high: a Focus Herb scored a whole swing for clearing a
  // one-turn wait and was played while a weapon sat ready, and carrying it
  // measured 17 points WORSE than an empty slot. Each one is now scored by
  // what it adds over the turn it costs, and a weapon that is ready makes the
  // wait-clearers worth nothing (docs/BALANCE.md part sixteen).
  const noneReady = weaponsOf(f, true).length === 0;
  // Ukiyo Duels: the magnitude its card carries (Level 1: the old constant).
  const mag = abilityValue(f, id);
  switch (id) {
    case "gamble":
      // Scored as an action in `scoreAction`; never reached from here.
      return LUCKY_DIE_EV;
    case "focus": {
      // v20.3: the longest-resting card plays NOW. Worth what that card is
      // worth this turn, but only while it is actually resting (a ready card
      // can simply be played, and the herb kept), less what the herb could
      // still do later.
      const slot = focusSlot(f);
      const card = slot === null ? null : f.kit.cards[slot];
      if (slot === null || !card || (f.cooldowns[slot] ?? 0) === 0) return 0;
      return cardScore(f, foe, card, mag) - ONE_SHOT_HOLD;
    }
    case "second-wind": {
      // v20.3: every wait is over now and you heal. The freed weapons swing
      // from next turn (the first whole, the rest each part of a swing), and
      // only when nothing is ready now: otherwise swing, and keep the wind.
      const freed = noneReady
        ? f.kit.cards
            .map((card, i) =>
              card?.kind === "weapon" && (f.cooldowns[i] ?? 0) >= 2 ? weaponWorth(f, card) - STRIKE_DAMAGE : 0,
            )
            .filter((v) => v > 0)
            .sort((a, b) => b - a)
        : [];
      const later = freed.length === 0 ? 0 : freed[0] + 0.5 * freed.slice(1).reduce((x, y) => x + y, 0);
      return later + healScore(f, mag);
    }
    case "whetstone": {
      // v20.4: the biggest READY weapon swings NOW for 3 more (a resting one
      // stays resting), so it is that swing with the 3 on it, less what
      // keeping the stone for a finishing blow is worth. With no weapon card
      // ready it sharpens the Attack.
      const slot = whetstoneSlot(f);
      const card = slot === null ? null : f.kit.cards[slot];
      if (slot === null || !card) {
        const dmg = STRIKE_DAMAGE + damageBonusOf(f) + mag;
        return dmg + (finishes(foe, dmg) ? LUCKY_LETHAL : 0) - ONE_SHOT_HOLD - STRIKE_DAMAGE;
      }
      return cardScore(f, foe, card, mag) - ONE_SHOT_HOLD;
    }
    case "loaded-die":
      // v20.3: a Lucky Roll of its own, thrown now and rolled twice. A
      // levelled one adds `mag` to a face that lands on them (3 in 4 throws).
      return luckyScore(f, foe, true) + mag * 0.75;
    case "smoke": {
      // v20.3: every attack on you THIS turn misses. Worth what they are
      // likely to land now, and everything when that could finish you.
      // v20.5: and every resting card comes `mag` turns closer (SMOKE_READY at Level 1), worth
      // a share of each card's edge over the default move of its kind.
      const t = threatNow(foe);
      return t.expected * ATTACK_RATE + (finishes(f, t.max) ? LUCKY_LETHAL * 0.5 : 0) + readiedWorth(f, mag);
    }
    case "poison":
      // Three ticks of one, unblockable, the first this turn.
      return Math.min(mag, foe.hp) * POISON_TICK * 0.9;
    case "battle-cry": {
      // +1 on every hit left in the fight: about their health over what you
      // land a turn. Worth a lot to a bare Attack (2 becomes 3), little to a
      // stack of big weapons that will finish them in four.
      const mine = Math.max(STRIKE_DAMAGE, bestFace(f, false, STRIKE_DAMAGE) * 0.75);
      return mag * (foe.hp / mine) * 0.8;
    }
    case "oath":
      // Armor (v19.3): every blow that reaches you lands for `mag` less
      // for OATH_TURNS, whatever you play; about three of them land.
      return mag * (OATH_TURNS - 1) * 0.85;
    case "mirror": {
      // v20.3: every hit on you THIS turn goes back whole, and you take none
      // of it: worth what they are likely to throw now, twice over (once not
      // taken, once landed on them), and a finish if it would finish them.
      const t = threatNow(foe);
      return (
        2 * t.expected * ATTACK_RATE +
        (t.expected > 0 ? mag * ATTACK_RATE : 0) +
        (t.max >= f.hp ? LUCKY_LETHAL * 0.5 : 0) +
        (t.expected >= foe.hp ? LUCKY_LETHAL * ATTACK_RATE : 0)
      );
    }
    case "iron-will":
    case "ox":
      // v20.5: PASSIVES. Never played, so never scored as a move.
      void hurt;
      return 0;
    case "firecracker":
      // Flat damage, so it is worth its face any time — and everything when it
      // is the blow that ends the fight.
      return finishes(foe, mag) ? 9 : mag;
    case "frost":
      // v20.5: their NEXT turn (this one plays out: both chose at once), every
      // bought card is frozen and they have the defaults and their abilities.
      // Worth what the best card they would have had ready then is worth over
      // the default move of its kind (delayed, not lost). And the ice keeps
      // every bought guard and heal off your NEXT blow: worth a finish when
      // that blow could end it and they hold something that would stop it.
      return mag * frozenWorth(foe) * FROST_DELAY + frostFinish(f, foe) + strikeDamage(f);
    case "hex": {
      // Takes 2 off each hit for two turns, but only off hits big enough to
      // lose it — a bare strike has only 1 to give.
      const theirs = bestFace(foe, true, STRIKE_DAMAGE);
      return Math.min(mag, theirs) * HEX_TURNS * 0.8;
    }
  }
}

/** Is this action a raised guard (the plain Defend or a bought shield)? */
function isGuard(f: FighterState, a: BattleAction): boolean {
  return a.kind === "guard" || (a.kind === "card" && cardAt(f, a.slot)?.kind === "shield");
}

/** Does this action burn a one-use card (the Lucky Roll or a bought ability)? */
function isOneShot(f: FighterState, a: BattleAction): boolean {
  return a.kind === "gamble" || (a.kind === "card" && cardAt(f, a.slot)?.kind === "special");
}

/** Is this action a blow (the plain Attack or a bought weapon)? */
function isHit(f: FighterState, a: BattleAction): boolean {
  return a.kind === "strike" || (a.kind === "card" && cardAt(f, a.slot)?.kind === "weapon");
}

/**
 * Honor-based policy temperature (Road bots): loose at the start of the Road, sharper by Kyoto.
 * Fighter-level bots use botTemperatureForLevel below; lookahead is chooseAction's `lookahead`.
 */
export const TEMPERATURE_START = 6;
export const TEMPERATURE_END = 2.5;
export const TEMPERATURE_END_HONOR = 5_300;

export const RANDOM_SHARE_START = 0.35;
export const RANDOM_SHARE_END_HONOR = 1_000;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Falls from 6 at 0 Honor to 2.5 at 5,300: bots get sharper as you go down the Road. */
export function botTemperature(honor: number): number {
  const t = clamp01(honor / TEMPERATURE_END_HONOR);
  return TEMPERATURE_START + (TEMPERATURE_END - TEMPERATURE_START) * t;
}

/** 35 % random moves at 0 Honor, none from 1,000. */
export function botRandomShare(honor: number): number {
  return RANDOM_SHARE_START * (1 - clamp01(honor / RANDOM_SHARE_END_HONOR));
}

/**
 * Level-based policy temperature: Level 1 is loose (6.0), Level 10 is sharp (1.5).
 */
export function botTemperatureForLevel(level: number): number {
  const lvl = Math.max(1, Math.min(10, Math.trunc(level)));
  const t = (lvl - 1) / 9;
  return 6.0 + (1.5 - 6.0) * t;
}

/**
 * Level-based random blunders: Level 1 has 35% blunders, dropping to 0% by Level 6+.
 */
export function botRandomShareForLevel(level: number): number {
  const lvl = Math.max(1, Math.min(10, Math.trunc(level)));
  const t = (lvl - 1) / 5;
  return Math.max(0, 0.35 * (1 - t));
}

/** Lightweight clone of a FighterState for 1-ply lookahead simulation. */
function cloneFighter(f: FighterState): FighterState {
  return {
    ...f,
    cooldowns: [...f.cooldowns],
    spent: [...f.spent],
    effects: f.effects.map((e) => ({ ...e })),
  };
}

/**
 * 1-ply lookahead: evaluate each action of f against the distribution of foe's likely actions.
 * Returns an adjusted score that factors in expected net HP advantage and lethal avoidance/capture.
 */
function lookaheadAdvantage(f: FighterState, foe: FighterState, a: BattleAction): number {
  const foeLegal = legalActions(foe);
  if (foeLegal.length === 0) return 0;

  // Estimate opponent move distribution via softmax over their basic scores
  const foeScores = foeLegal.map((b) => Math.max(0.1, scoreAction(foe, f, b)));
  const foeMaxScore = Math.max(...foeScores);
  const foeExp = foeScores.map((s) => Math.exp((s - foeMaxScore) / 1.5));
  const foeExpSum = foeExp.reduce((sum, v) => sum + v, 0);
  const foeProb = foeExp.map((v) => v / foeExpSum);

  let expected = 0;
  for (let j = 0; j < foeLegal.length; j++) {
    const b = foeLegal[j];
    const p = foeProb[j];
    if (p < 0.02) continue;

    const simA = cloneFighter(f);
    const simB = cloneFighter(foe);
    resolveTurn(simA, simB, a, b, () => 0.5, 1);

    const myHpDiff = simA.hp - f.hp;
    const foeHpDiff = simB.hp - foe.hp;
    let payoff = myHpDiff - foeHpDiff;

    if (simB.hp <= 0 && simA.hp > 0) payoff += 25; // winning KO
    else if (simA.hp <= 0 && simB.hp > 0) payoff -= 30; // fatal blunder!
    else if (simA.hp <= 0 && simB.hp <= 0) payoff -= 5; // double KO

    expected += p * payoff;
  }
  return expected;
}

/**
 * Pick an action. `temperature` mixes the choice — see the note above about why
 * it must not be zero. When `lookahead` is true (or a positive weight), blends
 * 1-ply simulation against opponent's action distribution.
 */
export function chooseAction(
  f: FighterState,
  foe: FighterState,
  rng: Rng,
  temperature = 1,
  lookahead: boolean | number = false,
): BattleAction {
  // v19.3: A GUARD ONLY HOLDS, so it is only ever worth raising when it stops
  // more than you could deal instead. While a guard hit back, the riposte paid
  // for a guard raised on the wrong turn; without it, every guard the noise
  // below picked over a better swing was a straight loss, and carrying ANY
  // shield measured worse than carrying none (a dead copy of Defend 1 cost
  // -2.6 points, purely from the extra roll of noise). So a guard that stops
  // no more than your best hit is not an option this turn, and while a bought
  // shield is ready the plain Defend, which never holds more, is not either.
  // Each action is scored ONCE (scoring reads the whole hand, and a pricing
  // run calls this a few hundred thousand times).
  const legal = legalActions(f).map((a) => ({ a, score: scoreAction(f, foe, a) }));
  const shieldReady = legal.some(({ a }) => a.kind === "card" && isGuard(f, a));
  const hit = Math.max(...legal.filter(({ a }) => isHit(f, a)).map(({ score }) => score));
  // v20: and a one-shot that is worth nothing right now (a Focus Herb with
  // nothing to clear, a Lucky Roll on a losing bet) is never burnt on the
  // noise: it would cost the turn AND the card.
  const filtered = legal.filter(
    ({ a, score }) =>
      !(a.kind === "guard" && shieldReady) &&
      !(isGuard(f, a) && score <= hit) &&
      !(isOneShot(f, a) && score <= 0),
  );
  const options = filtered.length > 0 ? filtered : legal;
  const lookaheadWeight = typeof lookahead === "number" ? Math.max(0, Math.min(1, lookahead)) : (lookahead ? 0.6 : 0);
  let best = options[0].a;
  let bestScore = -Infinity;
  for (const { a, score } of options) {
    let s = score;
    if (lookaheadWeight > 0) {
      const adv = lookaheadAdvantage(f, foe, a);
      s = score * (1 - lookaheadWeight) + adv * lookaheadWeight;
    }
    // Box-Muller from the injected rng keeps this seeded and replayable.
    const u = Math.max(1e-9, rng());
    const noise = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()) * temperature;
    const total = s + noise;
    if (total > bestScore) {
      bestScore = total;
      best = a;
    }
  }
  return best;
}

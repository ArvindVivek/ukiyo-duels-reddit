// One authored Gilded trait per card (PLAN 2.3). Each changes how the card plays, never just its
// numbers, and is built only from the KitTrait vocabulary (engine/turns.ts, with the Gilded-only
// perks in engine/types.ts GildedPerk). Weapons take weapon perks, shields thorns or toll, mends
// ward or cleanse (the Onsen Egg regen), abilities surge (the Smoke Bomb cleanse: its levels already grow surge).
// Each size is fitted so that Gilding one card in a mirror wins 52-62 % (tests/sim/balance.sim.ts,
// 2026-10-25). Toll alone barely moves a duel, so a toll shield also guards a little more; a
// cleanse mend also heals a little more. The Ginger Tea, which warded too well, trades heal for ward.
import { getItem } from "../items";
import type { KitTrait } from "../turns";
import type { CardId, GildedDef } from "../types";

function gild(id: CardId, text: string, trait: KitTrait, value?: number): [CardId, GildedDef] {
  const name = getItem(id)?.name ?? id;
  return [id, { name: `Gilded ${name}`, text, add: [trait], ...(value ? { value } : {}) }];
}

export const GILDED: Readonly<Record<CardId, GildedDef>> = Object.fromEntries([
  // ---- weapons ----
  gild("club", "A critical hit makes your next hit land 2 more.", { t: "echo", n: 2 }),
  gild("bow", "A critical hit makes your next hit land 4 more.", { t: "echo", n: 4 }),
  gild("tanto", "Strikes twice: a second hit of 1 with its own roll.", { t: "twin", n: 1 }),
  gild("naginata", "Lands a critical hit on a 5 as well as a 6.", { t: "keen" }),
  gild("kanabo", "A hit that lands poisons them for 1 turn.", { t: "venom", n: 1 }),
  gild("dagger", "Lands a critical hit on a 5 as well as a 6.", { t: "keen" }),
  gild("spear", "A critical hit makes your next hit land 4 more.", { t: "echo", n: 4 }),
  gild("sickle", "Lands a critical hit on a 5 as well as a 6.", { t: "keen" }),
  gild("katana", "Strikes twice: a second hit of 1 with its own roll.", { t: "twin", n: 1 }),
  gild("axe", "Lands a critical hit on a 5 as well as a 6.", { t: "keen" }),
  gild("hammer", "A critical hit makes your next hit land 1 more.", { t: "echo", n: 1 }),
  gild("sword", "A critical hit makes your next hit land 4 more.", { t: "echo", n: 4 }),
  gild("kunai", "A critical hit makes your next hit land 4 more.", { t: "echo", n: 4 }),
  gild("crossbow", "A critical hit makes your next hit land 1 more.", { t: "echo", n: 1 }),
  gild("viperfang", "Heals you 1 whenever it deals damage.", { t: "drain", n: 1 }),
  gild("frostblade", "Ignores 2 of their guard.", { t: "pierce", n: 2 }),
  gild("whip", "Lashes twice: a second hit of 1 with its own roll.", { t: "twin", n: 1 }),
  gild("leechblade", "A critical hit makes your next hit land 4 more.", { t: "echo", n: 4 }),
  // ---- shields: thorns hurt whoever hits the guard; toll makes their card rest longer ----
  gild("umbrella", "When it stops or softens a blow, the attacker takes 1.", { t: "thorns", n: 1 }),
  gild("buckler", "Guards 1 more. Blocking a whole blow makes the attacker's card rest 3 turns longer.", { t: "toll", n: 3 }, 1),
  gild("doorplank", "Guards 2 more. Blocking a whole blow makes the attacker's card rest 1 turn longer.", { t: "toll", n: 1 }, 2),
  gild("gauntlets", "When it stops or softens a blow, the attacker takes 1.", { t: "thorns", n: 1 }),
  gild("strawhat", "When it stops or softens a blow, the attacker takes 1.", { t: "thorns", n: 1 }),
  gild("ironshield", "When it stops or softens a blow, the attacker takes 2.", { t: "thorns", n: 2 }),
  gild("spikeshield", "When it stops or softens a blow, the attacker takes 1.", { t: "thorns", n: 1 }),
  gild("towershield", "Guards 2 more. Blocking a whole blow makes the attacker's card rest 3 turns longer.", { t: "toll", n: 3 }, 2),
  gild("oakshield", "When it stops or softens a blow, the attacker takes 1.", { t: "thorns", n: 1 }),
  gild("helmet", "Guards 2 more. Blocking a whole blow makes the attacker's card rest 2 turns longer.", { t: "toll", n: 2 }, 2),
  gild("armor", "When it stops or softens a blow, the attacker takes 1.", { t: "thorns", n: 1 }),
  gild("ricesack", "Guards 2 more. Blocking a whole blow makes the attacker's card rest 1 turn longer.", { t: "toll", n: 1 }, 2),
  gild("greatshield", "Guards 2 more. Blocking a whole blow makes the attacker's card rest 1 turn longer.", { t: "toll", n: 1 }, 2),
  gild("templebell", "When it stops or softens a blow, the attacker takes 3.", { t: "thorns", n: 3 }),
  gild("crate", "Guards 2 more. Blocking a whole blow makes the attacker's card rest 1 turn longer.", { t: "toll", n: 1 }, 2),
  gild("bambooguard", "When it stops or softens a blow, the attacker takes 1.", { t: "thorns", n: 1 }),
  gild("warfan", "When it stops or softens a blow, the attacker takes 1.", { t: "thorns", n: 1 }),
  gild("turtleshell", "Guards 2 more. Blocking a whole blow makes the attacker's card rest 3 turns longer.", { t: "toll", n: 3 }, 2),
  // ---- mends: ward holds off part of a blow while you heal; cleanse clears poison ----
  gild("greentea", "Also holds off 1 of a blow the turn you drink it.", { t: "ward", n: 1 }),
  gild("dango", "Also holds off 1 of a blow the turn you eat it.", { t: "ward", n: 1 }),
  gild("riceball", "Also holds off 1 of a blow the turn you eat it.", { t: "ward", n: 1 }),
  gild("bandages", "Also holds off 1 of a blow the turn you use them.", { t: "ward", n: 1 }),
  gild("misosoup", "Also holds off 1 of a blow the turn you drink it.", { t: "ward", n: 1 }),
  gild("salve", "Also holds off 1 of a blow the turn you use it.", { t: "ward", n: 1 }),
  gild("herbs", "Also holds off 1 of a blow the turn you use them.", { t: "ward", n: 1 }),
  gild("sake", "Also holds off 1 of a blow the turn you drink it.", { t: "ward", n: 1 }),
  gild("peach", "Also holds off 1 of a blow the turn you eat it.", { t: "ward", n: 1 }),
  gild("noodles", "Also holds off 1 of a blow the turn you eat them.", { t: "ward", n: 1 }),
  gild("medbox", "Heals 1 more, and clears any poison on you.", { t: "cleanse" }, 1),
  gild("gingertea", "Heals 2 less, but holds off 3 of a blow the turn you drink it.", { t: "ward", n: 3 }, -2),
  gild("ginseng", "Also holds off 1 of a blow the turn you use it.", { t: "ward", n: 1 }),
  gild("sweetpotato", "Heals 1 more, and clears any poison on you.", { t: "cleanse" }, 1),
  gild("honeypot", "Heals 1 more, and holds off 1 of a blow the turn you eat it.", { t: "ward", n: 1 }, 1),
  gild("plumwine", "Heals 2 more, and clears any poison on you.", { t: "cleanse" }, 2),
  // The Onsen Egg already wards, and a cleanse that heals 1 more wins too often: it grows regen.
  gild("onsenegg", "Also heals 1 more at the end of your next turn.", { t: "regen", n: 1 }),
  gild("lotustea", "Also holds off 1 of a blow the turn you drink it.", { t: "ward", n: 1 }),
  // ---- abilities: surge sets up your next hit ----
  gild("focusherb", "Also makes your next hit land 5 more.", { t: "surge", n: 5 }),
  gild("secondwind", "Also makes your next hit land 3 more.", { t: "surge", n: 3 }),
  gild("frostfan", "Also makes your next hit land 3 more.", { t: "surge", n: 3 }),
  gild("mirrorcharm", "Also makes your next hit land 1 more.", { t: "surge", n: 1 }),
  gild("luckydie", "Also makes your next hit land 4 more.", { t: "surge", n: 4 }),
  gild("ironvow", "Also makes your next hit land 4 more.", { t: "surge", n: 4 }),
  gild("whetstone", "Also makes your next hit land 1 more.", { t: "surge", n: 1 }),
  // Its levels already grow surge, so the Gilded Smoke Bomb clears poison and readies cards sooner.
  gild("smokebomb", "Your cards ready 3 more turns sooner, and it clears any poison on you.", { t: "cleanse" }, 3),
  // The two passives are never played: their surge fires when the charm does (engine-core hook).
  gild("luckycharm", "When it saves you, your next hit lands 1 more.", { t: "surge", n: 1 }),
  gild("oxcharm", "You start the fight with your next hit landing 1 more.", { t: "surge", n: 1 }),
  gild("warhorn", "Also makes your next hit land 2 more, right away.", { t: "surge", n: 2 }),
  gild("hexdoll", "Also makes your next hit land 3 more.", { t: "surge", n: 3 }),
  gild("firecracker", "Also makes your next hit land 2 more.", { t: "surge", n: 2 }),
  gild("poisonvial", "Also makes your next hit land 2 more.", { t: "surge", n: 2 }),
]);

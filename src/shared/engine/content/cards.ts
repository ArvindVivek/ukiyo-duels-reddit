// Rarity and the unlock path for all 68 collectible cards (PLAN 2.1, 2.4). Rarity is how unusual a
// card is, never how strong: level is the power. Seeded from Ukiyo's price tiers (price 1-2 leans
// Common, 5-6 leans Legendary, the two passives and the Mirror are Legendary); the sims tune it.
import type { CardId, Rarity } from "../types";

/** Every Item id in engine/items.ts except the four base moves. 24 Common, 20 Rare, 14 Epic, 10 Legendary. */
export const CARD_RARITY: Readonly<Record<CardId, Rarity>> = {
  // Weapons: 6 Common, 5 Rare, 4 Epic, 3 Legendary.
  club: "common",
  dagger: "common",
  sickle: "common",
  tanto: "common",
  kanabo: "common",
  bow: "common",
  katana: "rare",
  naginata: "rare",
  kunai: "rare",
  whip: "rare",
  frostblade: "rare",
  sword: "epic",
  axe: "epic",
  spear: "epic",
  leechblade: "epic",
  hammer: "legendary",
  crossbow: "legendary",
  viperfang: "legendary",
  // Shields: 7 Common, 5 Rare, 4 Epic, 2 Legendary.
  buckler: "common",
  ricesack: "common",
  strawhat: "common",
  umbrella: "common",
  doorplank: "common",
  bambooguard: "common",
  helmet: "common",
  gauntlets: "rare",
  ironshield: "rare",
  spikeshield: "rare",
  warfan: "rare",
  turtleshell: "rare",
  towershield: "epic",
  oakshield: "epic",
  crate: "epic",
  armor: "epic",
  greatshield: "legendary",
  templebell: "legendary",
  // Mends: 7 Common, 6 Rare, 3 Epic, 2 Legendary.
  riceball: "common",
  dango: "common",
  bandages: "common",
  misosoup: "common",
  peach: "common",
  sweetpotato: "common",
  greentea: "common",
  salve: "rare",
  herbs: "rare",
  sake: "rare",
  gingertea: "rare",
  honeypot: "rare",
  plumwine: "rare",
  ginseng: "epic",
  lotustea: "epic",
  noodles: "epic",
  medbox: "legendary",
  onsenegg: "legendary",
  // Abilities: 4 Common, 4 Rare, 3 Epic, 3 Legendary.
  secondwind: "common",
  poisonvial: "common",
  frostfan: "common",
  hexdoll: "common",
  focusherb: "rare",
  ironvow: "rare",
  warhorn: "rare",
  whetstone: "rare",
  luckydie: "epic",
  smokebomb: "epic",
  firecracker: "epic",
  luckycharm: "legendary",
  mirrorcharm: "legendary",
  oxcharm: "legendary",
};

/**
 * The 6 Common cards every account starts with, in hand order: they ARE the pre-built first hand
 * (two weapons, a shield, a mend, two abilities), so a new player can duel straight away.
 */
export const STARTER_CARDS: readonly CardId[] = ["club", "dagger", "buckler", "riceball", "secondwind", "poisonvial"];

/**
 * The Road pool (PLAN 2.4): PROVINCE_UNLOCKS[p - 1] joins the pool fortunes can drop when you reach
 * Province p. About 6 a province, Commons early and Legendaries late, so the Road is the unlock
 * path and the rare cards arrive once a player can read them.
 */
export const PROVINCE_UNLOCKS: readonly (readonly CardId[])[] = [
  // 1 Nihonbashi Bridge: 5 Common, 1 Rare.
  ["sickle", "strawhat", "dango", "bandages", "frostfan", "gauntlets"],
  // 2 Hakone Pass: 4 Common, 2 Rare.
  ["tanto", "umbrella", "misosoup", "hexdoll", "kunai", "salve"],
  // 3 Mishima: 3 Common, 3 Rare (the first Gilded slot opens here).
  ["bow", "ricesack", "peach", "katana", "ironshield", "warhorn"],
  // 4 Fuji fields: 2 Common, 3 Rare, the first Epic.
  ["kanabo", "greentea", "naginata", "sake", "ironvow", "sword"],
  // 5 Ōi River: 2 Common, 2 Rare, 1 Epic, the first Legendary.
  ["doorplank", "sweetpotato", "whip", "turtleshell", "firecracker", "hammer"],
  // 6 Okazaki: 1 Common, 2 Rare, 2 Epic, 1 Legendary (the second Gilded slot opens here).
  ["bambooguard", "herbs", "focusherb", "oakshield", "axe", "medbox"],
  // 7 Miya: 1 Common, 2 Rare, 2 Epic, 1 Legendary.
  ["helmet", "frostblade", "gingertea", "towershield", "lotustea", "luckycharm"],
  // 8 Kuwana: 2 Rare, 2 Epic, 2 Legendary.
  ["spikeshield", "honeypot", "spear", "smokebomb", "greatshield", "crossbow"],
  // 9 Lake Biwa: 2 Rare, 3 Epic, 2 Legendary.
  ["warfan", "whetstone", "leechblade", "ginseng", "crate", "onsenegg", "oxcharm"],
  // 10 Kyoto: 1 Rare, 3 Epic, 3 Legendary.
  ["plumwine", "armor", "noodles", "luckydie", "templebell", "viperfang", "mirrorcharm"],
];

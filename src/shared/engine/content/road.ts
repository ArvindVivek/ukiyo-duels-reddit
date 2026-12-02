// The Road (PLAN 3.1, 3.2): the 53 stations of the Tōkaidō, the old highway from Edo to Kyoto, in
// the order Hiroshige painted them. Each station is 100 Honor on from the last (0 at Nihonbashi,
// 5,300 at Ōtsu); crossing Sanjō Bridge into Kyoto opens the Court Ranks. Ten provinces give the
// arenas and the Honor floors you never drop below.
import type { CardId } from "../types";
import { PROVINCE_UNLOCKS } from "./cards";

/** Honor between two stations: about 40 matches at a 50% win rate (HONOR is +30/-25). */
export const HONOR_PER_STATION = 100;

/** Where everyone starts, at 0 Honor: Nihonbashi, the bridge in the heart of Edo. */
export const ROAD_START = "Nihonbashi";

export type StationReward =
  | { kind: "coins"; amount: number }
  | { kind: "card"; card: CardId }
  /** A pick of three cards from your Road pool. */
  | { kind: "pick3" }
  | { kind: "goldLeaf"; amount: 1 }
  | { kind: "cosmetic"; id: string }
  | { kind: "pearls"; amount: number };

export interface Station {
  /** 1..53. */
  n: number;
  name: string;
  /** The Honor that reaches it: n × 100. */
  honor: number;
  /** Paid once, the first time you reach it. */
  reward: StationReward;
}

/** In Hiroshige's order, Shinagawa (1) to Ōtsu (53). */
const STATION_NAMES = [
  "Shinagawa", "Kawasaki", "Kanagawa", "Hodogaya", "Totsuka", "Fujisawa", "Hiratsuka", "Ōiso",
  "Odawara", "Hakone", "Mishima", "Numazu", "Hara", "Yoshiwara", "Kanbara", "Yui", "Okitsu",
  "Ejiri", "Fuchū", "Mariko", "Okabe", "Fujieda", "Shimada", "Kanaya", "Nissaka", "Kakegawa",
  "Fukuroi", "Mitsuke", "Hamamatsu", "Maisaka", "Arai", "Shirasuka", "Futagawa", "Yoshida", "Goyu",
  "Akasaka", "Fujikawa", "Okazaki", "Chiryū", "Narumi", "Miya", "Kuwana", "Yokkaichi",
  "Ishiyakushi", "Shōno", "Kameyama", "Seki", "Sakanoshita", "Tsuchiyama", "Minakuchi", "Ishibe",
  "Kusatsu", "Ōtsu",
] as const;

/**
 * One reward per station. A Gold Leaf opens every province (the scarce Gilding part), cosmetics
 * and card gifts are spread so no stretch of the Road is empty, and Coins grow as levels get
 * dearer. Card gifts are Rare or Epic cards from a province you have already reached.
 */
const REWARDS: Readonly<Record<number, StationReward>> = {
  1: { kind: "coins", amount: 60 },
  2: { kind: "card", card: "sickle" },
  3: { kind: "cosmetic", id: "head-sedge" },
  4: { kind: "pick3" },
  5: { kind: "goldLeaf", amount: 1 },
  6: { kind: "coins", amount: 110 },
  7: { kind: "card", card: "kunai" },
  8: { kind: "cosmetic", id: "back-parasol" },
  9: { kind: "pearls", amount: 20 },
  10: { kind: "goldLeaf", amount: 1 },
  11: { kind: "coins", amount: 160 },
  12: { kind: "card", card: "katana" },
  13: { kind: "cosmetic", id: "cback-fuji" },
  14: { kind: "pick3" },
  15: { kind: "goldLeaf", amount: 1 },
  16: { kind: "coins", amount: 210 },
  17: { kind: "card", card: "naginata" },
  18: { kind: "cosmetic", id: "mask-kitsune" },
  19: { kind: "pearls", amount: 20 },
  20: { kind: "pick3" },
  21: { kind: "goldLeaf", amount: 1 },
  22: { kind: "coins", amount: 270 },
  23: { kind: "card", card: "whip" },
  24: { kind: "cosmetic", id: "frame-mist" },
  25: { kind: "pick3" },
  26: { kind: "pearls", amount: 30 },
  27: { kind: "goldLeaf", amount: 1 },
  28: { kind: "coins", amount: 330 },
  29: { kind: "card", card: "oakshield" },
  30: { kind: "cosmetic", id: "dice-cedar" },
  31: { kind: "pick3" },
  32: { kind: "pearls", amount: 30 },
  33: { kind: "goldLeaf", amount: 1 },
  34: { kind: "coins", amount: 390 },
  35: { kind: "card", card: "towershield" },
  36: { kind: "cosmetic", id: "top-traveller" },
  37: { kind: "pick3" },
  38: { kind: "pearls", amount: 40 },
  39: { kind: "goldLeaf", amount: 1 },
  40: { kind: "coins", amount: 450 },
  41: { kind: "card", card: "spear" },
  42: { kind: "cosmetic", id: "enter-ferry" },
  43: { kind: "pick3" },
  44: { kind: "coins", amount: 490 },
  45: { kind: "pearls", amount: 40 },
  46: { kind: "goldLeaf", amount: 1 },
  47: { kind: "coins", amount: 520 },
  48: { kind: "card", card: "ginseng" },
  49: { kind: "cosmetic", id: "nobori-wave" },
  50: { kind: "pick3" },
  51: { kind: "pearls", amount: 50 },
  52: { kind: "cosmetic", id: "wfin-moon" },
  53: { kind: "goldLeaf", amount: 1 },
};

export const STATIONS: readonly Station[] = STATION_NAMES.map((name, i) => ({
  n: i + 1,
  name,
  honor: (i + 1) * HONOR_PER_STATION,
  reward: REWARDS[i + 1],
}));

export interface Province {
  /** 1..10. */
  n: number;
  name: string;
  /** The arena you duel in while here. */
  arena: string;
  /** Honor that enters it; you never drop below the floor of the province you are in. */
  honor: number;
  /** The cards that join your Road pool here (cards.ts PROVINCE_UNLOCKS). */
  unlocks: readonly CardId[];
}

const PROVINCE_ROWS: readonly [name: string, arena: string, honor: number][] = [
  ["Nihonbashi Bridge", "The wooden bridge at dawn, fish market crowds behind", 0],
  ["Hakone Pass", "A mountain path between tall cedars", 500],
  ["Mishima", "A shrine gate in the morning mist", 1_000],
  ["Fuji Fields", "Open fields under Mount Fuji", 1_500],
  ["Ōi River", "The river ford, porters carrying travellers across", 2_100],
  ["Okazaki", "The long bridge below Okazaki castle", 2_700],
  ["Miya", "The harbor shrine, boats waiting for the tide", 3_300],
  ["Kuwana", "The ferry landing at dusk", 3_900],
  ["Lake Biwa", "The lakeshore by moonlight", 4_600],
  ["Kyoto", "Sanjō Bridge, the end of the road", 5_300],
];

export const PROVINCES: readonly Province[] = PROVINCE_ROWS.map(([name, arena, honor], i) => ({
  n: i + 1,
  name,
  arena,
  honor,
  unlocks: PROVINCE_UNLOCKS[i],
}));

/** The province a player with `honor` is in. */
export function provinceAt(honor: number): Province {
  let p = PROVINCES[0];
  for (const q of PROVINCES) if (honor >= q.honor) p = q;
  return p;
}

/** The lowest Honor a loss can take you to: your province's start. */
export function honorFloor(honor: number): number {
  return provinceAt(honor).honor;
}

/** Applies a match's Honor change, never below the current province's floor or below 0. */
export function applyHonor(honor: number, change: number): number {
  return Math.max(honorFloor(honor), honor + change);
}

/** The furthest station reached at `honor`, or 0 while still at Nihonbashi. */
export function stationAt(honor: number): number {
  return Math.max(0, Math.min(STATIONS.length, Math.floor(honor / HONOR_PER_STATION)));
}

/**
 * Gilded cards a hand may carry: none at first, one from Province 3 (once you can read a hand)
 * and two from Province 6.
 */
export const GILDED_SLOT_PROVINCES: readonly number[] = [3, 6];

export function gildedSlots(honor: number): number {
  const p = provinceAt(honor).n;
  return GILDED_SLOT_PROVINCES.filter((q) => p >= q).length;
}

/** Every card in the Road pool at `honor`: the starter cards are added by the caller's collection. */
export function roadPool(honor: number): CardId[] {
  const p = provinceAt(honor).n;
  return PROVINCES.filter((q) => q.n <= p).flatMap((q) => q.unlocks);
}

// Every card to the 3D prop family it is drawn with (client/contracts.ts PropClassOf). The stage
// picks a model per family and the Director picks an animation and a trail per family, so a new
// card only needs a row here to look right in a fight.
import type { PropClass, PropClassOf } from "./contracts";
import { getItem } from "../../shared/engine/items";

/** Every card in the catalog (engine/items ITEMS), the base cards and the four always-there moves. */
export const PROP_CLASS: Readonly<Record<string, PropClass>> = {
  // weapons
  club: "heavy",
  bow: "bow",
  tanto: "dagger",
  naginata: "polearm",
  kanabo: "heavy",
  dagger: "dagger",
  spear: "polearm",
  sickle: "blade",
  katana: "blade",
  axe: "heavy",
  hammer: "heavy",
  sword: "blade",
  kunai: "thrown",
  crossbow: "crossbow",
  viperfang: "dagger",
  frostblade: "blade",
  whip: "whip",
  leechblade: "blade",
  // shields: round for what you hold up, tower for what you stand behind, plank for what you duck behind
  umbrella: "shield-round",
  buckler: "shield-round",
  doorplank: "shield-plank",
  gauntlets: "shield-round",
  strawhat: "shield-round",
  ironshield: "shield-round",
  spikeshield: "shield-round",
  towershield: "shield-tower",
  oakshield: "shield-round",
  helmet: "shield-round",
  armor: "shield-tower",
  ricesack: "shield-plank",
  greatshield: "shield-tower",
  templebell: "charm",
  crate: "shield-plank",
  bambooguard: "shield-plank",
  warfan: "shield-round",
  turtleshell: "shield-round",
  // mends
  greentea: "cup",
  dango: "food",
  riceball: "food",
  bandages: "scroll",
  misosoup: "bowl",
  salve: "bottle",
  herbs: "food",
  sake: "bottle",
  peach: "food",
  noodles: "bowl",
  medbox: "bottle",
  gingertea: "cup",
  ginseng: "food",
  sweetpotato: "food",
  honeypot: "bottle",
  plumwine: "bottle",
  onsenegg: "bowl",
  lotustea: "cup",
  // abilities
  focusherb: "scroll",
  secondwind: "scroll",
  frostfan: "charm",
  mirrorcharm: "charm",
  luckydie: "dice",
  ironvow: "scroll",
  whetstone: "scroll",
  smokebomb: "thrown",
  luckycharm: "charm",
  oxcharm: "charm",
  warhorn: "charm",
  hexdoll: "charm",
  firecracker: "thrown",
  poisonvial: "bottle",
  // the base cards and the four always-there moves
  "base-attack": "blade",
  "base-defend": "shield-round",
  "base-heal": "cup",
  "base-luck": "dice",
  strike: "blade",
  guard: "shield-round",
  tend: "cup",
  gamble: "dice",
};

/** A card this build has no row for still gets a prop of its own kind, never nothing. */
const BY_SLOT: Record<string, PropClass> = { weapon: "blade", shield: "shield-round", mend: "cup", special: "scroll" };

export const propClassOf: PropClassOf = (card) => {
  const known = PROP_CLASS[card];
  if (known) return known;
  const item = getItem(card);
  return (item && BY_SLOT[item.slot]) ?? "scroll";
};

/**
 * Where the free hand takes hold of a two-handed weapon, in the holding hand's socket frame (the
 * hand frame of propModels.ts: the haft runs along +z, the crossbow stock along -y). The off-hand
 * IK (ik.ts) lays the other fist there whenever the pose's two-hand weight is up. A class missing
 * here is held in one hand. The bow is missing on purpose: its draw hand is posed by the clips.
 */
export const OFF_HAND_GRIP: Readonly<Partial<Record<PropClass, readonly [number, number, number]>>> = {
  // Katana and kama: the second fist just below the first, on the 0.24 m wrapped grip.
  blade: [0, 0, -0.085],
  // Kanabo, axe, hammer: hands apart on the haft for leverage, short of the pommel (about -0.19).
  heavy: [0, 0, -0.14],
  // Yari: the other hand back toward the butt, so a thrust drives the shaft with both arms (a hand
  // further up the shaft would sit beyond the thrusting fist, out of the arm's reach).
  polearm: [0, 0, -0.35],
  // The right hand cradles the fore-stock from below (the stock's bottom face is at z -0.01).
  crossbow: [0, -0.2, -0.06],
};

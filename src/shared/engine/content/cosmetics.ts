// Wanderers, style parts, dyes, the Fan (emotes) and the Bow (PLAN Part 5). None of it changes a
// fight, ever: these are looks. Every Japanese word a player sees carries a short plain gloss.

// ---- style slots ----------------------------------------------------------------------------------

export const STYLE_SLOTS = [
  "body",
  "skinTone",
  "face",
  "hair",
  "hairColor",
  "headwear",
  "mask",
  "top",
  "bottom",
  "footwear",
  "back",
  "weaponFinish",
  "shieldFinish",
  "diceSkin",
  "cardBack",
  "printFrame",
  "nobori",
  "kamon",
  "entrance",
  "victoryPose",
  "koFlourish",
] as const;
export type StyleSlot = (typeof STYLE_SLOTS)[number];

/** What each slot is called on the style screen, with a gloss where the word is Japanese. */
export const STYLE_SLOT_LABEL: Readonly<Record<StyleSlot, string>> = {
  body: "Body",
  skinTone: "Skin tone",
  face: "Face",
  hair: "Hair",
  hairColor: "Hair color",
  headwear: "Headwear",
  mask: "Mask",
  top: "Top",
  bottom: "Bottom",
  footwear: "Footwear",
  back: "Back item",
  weaponFinish: "Weapon finish (every weapon you swing)",
  shieldFinish: "Shield finish",
  diceSkin: "Dice",
  cardBack: "Card back",
  printFrame: "Card print frame",
  nobori: "Nobori (your tall banner)",
  kamon: "Kamon (your family crest)",
  entrance: "Walk-in entrance",
  victoryPose: "Victory pose",
  koFlourish: "Knockout flourish",
};

/**
 * Every outfit part has three dye channels, so one part comes in many colors. Gear finishes,
 * dice and the rest are fixed looks and take no dye.
 */
export const DYE_CHANNELS = ["main", "trim", "accent"] as const;
export type DyeChannel = (typeof DYE_CHANNELS)[number];
export const DYEABLE_SLOTS: readonly StyleSlot[] = ["headwear", "top", "bottom", "footwear", "back", "nobori", "kamon"];

/** The dye colors anyone can use, named plainly. */
export const DYES: readonly { id: string; name: string; hex: string }[] = [
  { id: "ink", name: "Ink black", hex: "#1f1d1a" },
  { id: "indigo", name: "Indigo", hex: "#2c3e6b" },
  { id: "vermilion", name: "Vermilion red", hex: "#d2452c" },
  { id: "pine", name: "Pine green", hex: "#3d6b4a" },
  { id: "persimmon", name: "Persimmon orange", hex: "#e07b39" },
  { id: "plum", name: "Plum", hex: "#6b3a5b" },
  { id: "straw", name: "Straw gold", hex: "#d8b863" },
  { id: "snow", name: "Snow white", hex: "#f2efe6" },
  { id: "sky", name: "Sky blue", hex: "#7fa8c9" },
  { id: "sakura", name: "Cherry blossom pink", hex: "#e8a7b4" },
];

/**
 * A Wanderer's three dyes, one per channel of its dye mask (dye 1, 2, 3: DYE_AREAS says what each
 * covers). Null keeps the color the Wanderer was made in. Each Wanderer keeps its own set.
 */
export type DyeSet = readonly [string | null, string | null, string | null];
export const NO_DYES: DyeSet = [null, null, null];

/**
 * What each dye covers on each Wanderer, in plain words for the dye picker. Kept in step with the
 * fighters' dye masks (art/blender/characters/manifest.py DYES, which the Blender build paints).
 */
export const DYE_AREAS: Readonly<Record<string, readonly [string, string, string]>> = {
  ronin: ["Kimono and sleeves", "Hakama (wide trousers)", "Obi (sash) and back knot"],
  kunoichi: ["Top, sleeves and hood", "Shorts, leggings and arm guards", "Obi, headband and scarf"],
  "shrine-keeper": ["Kosode (white robe) and sleeves", "Hakama (red trousers)", "Sash and front bow"],
  sumo: ["Mawashi (hip cloth)", "Belt and back knot", "Rope and rope knot"],
  "warrior-monk": ["Robe and sleeves", "Hakama (wide trousers)", "Stole, obi and bead tassel"],
  "kabuki-star": ["Kimono and sleeves", "Lapels and hakama", "Obi and back knot"],
  "pearl-diver": ["Tunic", "Shorts", "Belt and side knot"],
  "tanuki-trickster": ["Vest", "Vest trim", "Belt and knot"],
};

/** A dye's color, or null for "as made" (and for an id that isn't a dye). */
export function dyeHex(id: string | null): string | null {
  return (id && DYES.find((d) => d.id === id)?.hex) ?? null;
}

/** A stored dye set read safely: anything that isn't a known dye keeps that channel as made. */
export function readDyes(raw: unknown): DyeSet {
  if (!Array.isArray(raw)) return NO_DYES;
  const one = (i: number): string | null => {
    const id: unknown = raw[i];
    return typeof id === "string" && dyeHex(id) !== null ? id : null;
  };
  return [one(0), one(1), one(2)];
}

/** Whether a set dyes nothing (every channel as made). */
export function undyed(dyes: DyeSet): boolean {
  return dyes.every((d) => d === null);
}

/** Whether two sets dye every channel alike. */
export function sameDyes(a: DyeSet, b: DyeSet): boolean {
  return a.every((d, i) => d === b[i]);
}

/**
 * The colors the far fighter wears when both fighters are the same Wanderer in the same colors,
 * so a mirror match still tells you from them at a glance. A red top leads because most Wanderers
 * are made in blues, purples and whites (an indigo first set read too close to the Ronin's own blue
 * on the stage); the second set covers a player who wears the first.
 */
const RIVAL_SETS: readonly DyeSet[] = [
  ["vermilion", "ink", "straw"],
  ["indigo", "snow", "vermilion"],
];

/** The far fighter's colors in a mirror match: a set unlike the near fighter's. */
export function rivalDyes(near: DyeSet): DyeSet {
  return RIVAL_SETS.find((s) => !sameDyes(s, near)) ?? RIVAL_SETS[0];
}

// ---- parts ----------------------------------------------------------------------------------------

/** Where a part comes from (PLAN 5): free at the start, the shop, the Road, the pass, and so on. */
export type CosmeticSource = "starter" | "shop" | "road" | "pass" | "mastery" | "pilgrimage" | "event";

export interface CosmeticPart {
  id: string;
  slot: StyleSlot;
  name: string;
  source: CosmeticSource;
  /** Shop price. Null for a part you earn instead of buy. */
  pearls: number | null;
  coins: number | null;
}

/**
 * Shop prices: about 3 days of free Pearls for a small part, a week or two for a showpiece.
 * Coins buy the plain basics so a free player can dress up from day one.
 */
function part(id: string, slot: StyleSlot, name: string, source: CosmeticSource, price: { pearls?: number; coins?: number } = {}): CosmeticPart {
  return { id, slot, name, source, pearls: price.pearls ?? null, coins: price.coins ?? null };
}

export const COSMETICS: readonly CosmeticPart[] = [
  // body and skin: always free, everyone picks freely
  part("body-slim", "body", "Slim", "starter"),
  part("body-broad", "body", "Broad", "starter"),
  part("body-heavy", "body", "Heavy", "starter"),
  part("skin-1", "skinTone", "Skin tone 1", "starter"),
  part("skin-2", "skinTone", "Skin tone 2", "starter"),
  part("skin-3", "skinTone", "Skin tone 3", "starter"),
  part("skin-4", "skinTone", "Skin tone 4", "starter"),
  part("skin-5", "skinTone", "Skin tone 5", "starter"),
  part("skin-6", "skinTone", "Skin tone 6", "starter"),
  // faces
  part("face-calm", "face", "Calm", "starter"),
  part("face-fierce", "face", "Fierce", "starter"),
  part("face-grin", "face", "Grin", "starter"),
  part("face-scar", "face", "Old scar", "shop", { coins: 500 }),
  // hair
  part("hair-topknot", "hair", "Topknot", "starter"),
  part("hair-long", "hair", "Long and loose", "starter"),
  part("hair-bun", "hair", "High bun", "starter"),
  part("hair-shaved", "hair", "Shaved", "starter"),
  part("hair-wild", "hair", "Wild mane", "shop", { coins: 800 }),
  part("hair-braid", "hair", "Long braid", "shop", { coins: 800 }),
  part("hair-sumo", "hair", "Sumo topknot", "shop", { pearls: 40 }),
  part("hair-tanuki", "hair", "Shaggy tanuki fur (a raccoon-dog spirit)", "shop", { pearls: 60 }),
  part("haircol-black", "hairColor", "Black", "starter"),
  part("haircol-brown", "hairColor", "Brown", "starter"),
  part("haircol-silver", "hairColor", "Silver", "shop", { coins: 400 }),
  part("haircol-red", "hairColor", "Fox red", "shop", { pearls: 30 }),
  // headwear
  part("head-own", "headwear", "Wanderer's own", "starter"),
  part("head-none", "headwear", "Nothing", "starter"),
  part("head-headband", "headwear", "Headband", "starter"),
  part("head-sedge", "headwear", "Sedge hat (a wide woven travel hat)", "road"),
  part("head-kabuto", "headwear", "Kabuto (a samurai helmet)", "shop", { pearls: 120 }),
  part("head-hood", "headwear", "Ninja hood", "shop", { pearls: 60 }),
  part("head-shrine", "headwear", "Shrine cap", "pass"),
  // masks
  part("mask-none", "mask", "No mask", "starter"),
  part("mask-noh", "mask", "Noh mask (a calm theater face)", "shop", { pearls: 100 }),
  part("mask-kitsune", "mask", "Kitsune mask (a fox spirit)", "road"),
  part("mask-oni", "mask", "Oni mask (a horned ogre)", "pilgrimage"),
  part("mask-hyottoko", "mask", "Hyottoko mask (a comic fool)", "event"),
  // tops
  part("top-gi", "top", "Plain jacket", "starter"),
  part("top-haori", "top", "Haori (a long open coat)", "shop", { coins: 1_200 }),
  part("top-kimono", "top", "Patterned kimono", "shop", { pearls: 80 }),
  part("top-armor", "top", "Lacquered armor", "shop", { pearls: 150 }),
  part("top-robe", "top", "Monk's robe", "pass"),
  part("top-traveller", "top", "Traveller's coat", "road"),
  part("top-diver", "top", "Diver's wrap", "shop", { pearls: 80 }),
  part("top-mawashi", "top", "Mawashi (a sumo belt)", "shop", { pearls: 40 }),
  // bottoms
  part("bottom-hakama", "bottom", "Hakama (wide pleated trousers)", "starter"),
  part("bottom-wrap", "bottom", "Wrapped trousers", "starter"),
  part("bottom-shorts", "bottom", "Short trousers", "shop", { coins: 400 }),
  part("bottom-armored", "bottom", "Armored skirt", "shop", { pearls: 60 }),
  part("bottom-festival", "bottom", "Festival trousers", "pass"),
  // footwear
  part("feet-sandals", "footwear", "Straw sandals", "starter"),
  part("feet-tabi", "footwear", "Tabi (split-toe socks)", "shop", { coins: 400 }),
  part("feet-geta", "footwear", "Geta (wooden clogs)", "shop", { pearls: 30 }),
  part("feet-bare", "footwear", "Bare feet", "starter"),
  // back items
  part("back-none", "back", "Nothing", "starter"),
  part("back-quiver", "back", "Quiver", "shop", { coins: 1_000 }),
  part("back-parasol", "back", "Paper parasol", "road"),
  part("back-banner", "back", "Back banner", "pass"),
  // weapon finishes (every weapon prop)
  part("wfin-steel", "weaponFinish", "Plain steel", "starter"),
  part("wfin-lacquer", "weaponFinish", "Red lacquer", "shop", { pearls: 120 }),
  part("wfin-moon", "weaponFinish", "Moonlit silver", "road"),
  part("wfin-sakura", "weaponFinish", "Cherry blossom", "event"),
  // shield finishes
  part("sfin-wood", "shieldFinish", "Plain wood", "starter"),
  part("sfin-wave", "shieldFinish", "Great wave", "shop", { pearls: 100 }),
  part("sfin-gold", "shieldFinish", "Gold leaf trim", "mastery"),
  // dice
  part("dice-bone", "diceSkin", "Bone dice", "starter"),
  part("dice-cedar", "diceSkin", "Cedar dice", "road"),
  part("dice-jade", "diceSkin", "Jade dice", "shop", { pearls: 80 }),
  part("dice-lantern", "diceSkin", "Paper lantern dice", "pass"),
  // card backs
  part("cback-ink", "cardBack", "Ink wash", "starter"),
  part("cback-fuji", "cardBack", "Mount Fuji", "road"),
  part("cback-crane", "cardBack", "Flying cranes", "shop", { pearls: 60 }),
  // print frames
  part("frame-plain", "printFrame", "Plain frame", "starter"),
  part("frame-mist", "printFrame", "Mist frame", "road"),
  part("frame-master", "printFrame", "Master's frame", "mastery"),
  // nobori (banners)
  part("nobori-plain", "nobori", "Plain banner", "starter"),
  part("nobori-wave", "nobori", "Wave banner", "road"),
  part("nobori-festival", "nobori", "Festival banner", "pass"),
  // kamon (crests)
  part("kamon-circle", "kamon", "Ring crest", "starter"),
  part("kamon-wisteria", "kamon", "Wisteria crest", "shop", { pearls: 50 }),
  part("kamon-crane", "kamon", "Crane crest", "pilgrimage"),
  // entrances
  part("enter-walk", "entrance", "Steady walk", "starter"),
  part("enter-leaves", "entrance", "Through falling leaves", "shop", { pearls: 150 }),
  part("enter-ferry", "entrance", "Off the ferry", "road"),
  // victory poses: one per Wanderer, plus earned extras
  part("pose-sheathe", "victoryPose", "Slow sheathe", "starter"),
  part("pose-vanish", "victoryPose", "Vanish in smoke", "shop", { pearls: 100 }),
  part("pose-prayer", "victoryPose", "Quiet prayer", "shop", { pearls: 100 }),
  part("pose-stomp", "victoryPose", "Ground stomp", "shop", { pearls: 100 }),
  part("pose-staff", "victoryPose", "Staff spin", "shop", { pearls: 100 }),
  part("pose-mie", "victoryPose", "Mie (a kabuki freeze-pose)", "shop", { pearls: 100 }),
  part("pose-pearl", "victoryPose", "Holds up a pearl", "shop", { pearls: 100 }),
  part("pose-leaf", "victoryPose", "Leaf on the head, and a puff", "shop", { pearls: 100 }),
  // knockout flourishes
  part("ko-ink", "koFlourish", "Ink splash", "starter"),
  part("ko-petals", "koFlourish", "Falling petals", "pass"),
  part("ko-gold", "koFlourish", "Gold-ink burst", "pilgrimage"),
];

/** A part by id. */
export function partOf(id: string): CosmeticPart | undefined {
  return COSMETICS.find((p) => p.id === id);
}

// ---- gear -----------------------------------------------------------------------------------------

/**
 * The parts a fighter wears in 3D over their Wanderer, the same whichever Wanderer they are:
 * headwear, a mask, a back item, the finish on their weapons and shields, and their dice. Headwear
 * starts as the Wanderer's own (whatever it wears on its head, if anything); any other choice,
 * "Nothing" too, takes that off. A mask and headwear are worn together.
 */
export const GEAR_SLOTS = ["headwear", "mask", "back", "weaponFinish", "shieldFinish", "diceSkin"] as const;
export type GearSlot = (typeof GEAR_SLOTS)[number];
/** Part ids by slot; a slot left out wears its starter. */
export type Gear = Readonly<Partial<Record<GearSlot, string>>>;

/** What each slot wears when nothing else is chosen: the Wanderer's own headwear, no mask, nothing on the back, the plain finishes. */
export const GEAR_DEFAULT: Readonly<Record<GearSlot, string>> = {
  headwear: "head-own",
  mask: "mask-none",
  back: "back-none",
  weaponFinish: "wfin-steel",
  shieldFinish: "sfin-wood",
  diceSkin: "dice-bone",
};

/** Stored gear read safely: only known parts in their own slot, and the starters left out. */
export function readGear(raw: unknown): Gear {
  const out: Partial<Record<GearSlot, string>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const slot of GEAR_SLOTS) {
    const id: unknown = (raw as Record<string, unknown>)[slot];
    if (typeof id === "string" && id !== GEAR_DEFAULT[slot] && partOf(id)?.slot === slot) out[slot] = id;
  }
  return out;
}

/** The part a slot wears: the chosen one, else the starter. */
export function gearIn(gear: Gear | undefined, slot: GearSlot): string {
  return gear?.[slot] ?? GEAR_DEFAULT[slot];
}

// ---- Wanderers ----------------------------------------------------------------------------------

export interface Wanderer {
  id: string;
  name: string;
  /** Two plain sentences. */
  bio: string;
  /** What they say walking in. */
  intro: string;
  /** Part ids, one per slot they fill. */
  parts: Partial<Record<StyleSlot, string>>;
  /** Unlock price in Pearls, or null for one you start with. */
  pearls: number | null;
}

/** The original eight (PLAN 5). A Wanderer is a starting look: players mix any parts they own. */
export const WANDERERS: readonly Wanderer[] = [
  {
    id: "ronin",
    name: "Ronin",
    bio: "A sword for hire with no lord to serve. Walks the road alone and pays every debt.",
    intro: "One more duel, then the road again.",
    parts: { body: "body-broad", hair: "hair-topknot", headwear: "head-sedge", top: "top-haori", bottom: "bottom-hakama", footwear: "feet-sandals", victoryPose: "pose-sheathe" },
    pearls: null,
  },
  {
    id: "kunoichi",
    name: "Kunoichi",
    bio: "A ninja who works in the dark. You only see her when she wants you to.",
    intro: "You will not see the first blow.",
    parts: { body: "body-slim", hair: "hair-bun", headwear: "head-hood", top: "top-gi", bottom: "bottom-wrap", footwear: "feet-tabi", victoryPose: "pose-vanish" },
    pearls: 300,
  },
  {
    id: "shrine-keeper",
    name: "Shrine Keeper",
    bio: "Sweeps the shrine steps at dawn and guards them at dusk. Patient, until she is not.",
    intro: "The shrine asks for a fair fight.",
    parts: { body: "body-slim", hair: "hair-long", headwear: "head-shrine", top: "top-kimono", bottom: "bottom-hakama", footwear: "feet-geta", victoryPose: "pose-prayer" },
    pearls: 300,
  },
  {
    id: "sumo",
    name: "Sumo",
    bio: "A champion wrestler who left the ring for the road. Every step shakes the floor.",
    intro: "Step into my circle.",
    parts: { body: "body-heavy", hair: "hair-sumo", top: "top-mawashi", footwear: "feet-bare", victoryPose: "pose-stomp" },
    pearls: 300,
  },
  {
    id: "warrior-monk",
    name: "Warrior Monk",
    bio: "A mountain monk who trains with the staff before sunrise. Calm, and very hard to move.",
    intro: "Breathe in. Now, begin.",
    parts: { body: "body-broad", hair: "hair-shaved", top: "top-robe", bottom: "bottom-wrap", footwear: "feet-sandals", victoryPose: "pose-staff" },
    pearls: 300,
  },
  {
    id: "kabuki-star",
    name: "Kabuki Star",
    bio: "The most famous face on the theater stage. Every fight is a performance.",
    intro: "The curtain rises. Watch closely.",
    parts: { body: "body-slim", hair: "hair-wild", top: "top-kimono", bottom: "bottom-hakama", footwear: "feet-geta", mask: "mask-noh", victoryPose: "pose-mie" },
    pearls: 500,
  },
  {
    id: "pearl-diver",
    name: "Pearl Diver",
    bio: "Dives the cold sea for pearls and comes up smiling. Holds her breath, and her nerve.",
    intro: "The deep taught me to wait.",
    parts: { body: "body-slim", hair: "hair-braid", top: "top-diver", bottom: "bottom-shorts", footwear: "feet-bare", victoryPose: "pose-pearl" },
    pearls: 500,
  },
  {
    id: "tanuki-trickster",
    name: "Tanuki Trickster",
    bio: "A tanuki (a raccoon-dog spirit) who can change shape with a leaf on its head. Loves a good joke, most of all on you.",
    intro: "Is it really me? Guess again.",
    parts: { body: "body-heavy", hair: "hair-tanuki", top: "top-traveller", bottom: "bottom-wrap", footwear: "feet-bare", victoryPose: "pose-leaf" },
    pearls: 500,
  },
];

// ---- the Fan (emotes) ----------------------------------------------------------------------------

/**
 * Pose: a kabuki freeze-pose (mie) with woodblock speed lines. Seal: a red name stamp (hanko)
 * slammed onto the screen. Call: a short shout, like the calls (kakegoe) a kabuki crowd gives.
 */
export type EmoteKind = "pose" | "seal" | "call";

export interface Emote {
  id: string;
  kind: EmoteKind;
  /** What the player reads (and, for a call, hears). Short, plain, kind. */
  text: string;
  source: CosmeticSource;
  pearls: number | null;
}

export const EMOTES: readonly Emote[] = [
  { id: "pose-glare", kind: "pose", text: "Glare", source: "starter", pearls: null },
  { id: "pose-fan", kind: "pose", text: "Fan flourish", source: "starter", pearls: null },
  { id: "pose-arms", kind: "pose", text: "Arms crossed", source: "shop", pearls: 40 },
  { id: "pose-point", kind: "pose", text: "Point and stare", source: "shop", pearls: 40 },
  { id: "pose-stamp", kind: "pose", text: "Foot stamp", source: "pass", pearls: null },
  { id: "pose-lion", kind: "pose", text: "Lion's mane toss", source: "event", pearls: null },
  { id: "seal-nice", kind: "seal", text: "Nice!", source: "starter", pearls: null },
  { id: "seal-thanks", kind: "seal", text: "Thank you", source: "starter", pearls: null },
  { id: "seal-oops", kind: "seal", text: "Oops", source: "starter", pearls: null },
  { id: "seal-wow", kind: "seal", text: "Wow", source: "shop", pearls: 40 },
  { id: "seal-luck", kind: "seal", text: "Good luck", source: "road", pearls: null },
  { id: "seal-hmm", kind: "seal", text: "Hmm…", source: "pass", pearls: null },
  { id: "call-ready", kind: "call", text: "Here I come!", source: "starter", pearls: null },
  { id: "call-again", kind: "call", text: "Once more!", source: "shop", pearls: 40 },
  { id: "call-steady", kind: "call", text: "Steady now.", source: "shop", pearls: 40 },
  { id: "call-roll", kind: "call", text: "What a roll!", source: "pass", pearls: null },
  { id: "call-bravo", kind: "call", text: "Bravo!", source: "pilgrimage", pearls: null },
  { id: "call-patience", kind: "call", text: "Patience…", source: "mastery", pearls: null },
];

/** The Fan a new player starts with, one emote per slot. */
export const DEFAULT_FAN: readonly string[] = ["pose-glare", "pose-fan", "seal-nice", "seal-thanks", "seal-oops", "call-ready"];

export const FAN = {
  /** Six slots, opened like a folding fan. */
  slots: 6,
  /** At most 3 emotes in any 10 seconds: enough to react, not enough to spam. */
  maxPerWindow: 3,
  windowMs: 10_000,
  /** Either player can mute the other for the rest of the match. */
  canMute: true,
  /** There is no free-text chat, so there is nothing to moderate. */
  freeText: false,
} as const;

/**
 * The six emotes a player carries into a duel: the `fan` they saved on their style row when every one
 * is a real emote they own (or a starter), else the starter Fan. The server checks a sent emote against
 * this, so a client cannot play one it does not have.
 */
export function fanOf(equipped: Record<string, unknown>, owned: readonly string[]): readonly string[] {
  const saved = equipped.fan;
  if (!Array.isArray(saved) || saved.length !== FAN.slots) return DEFAULT_FAN;
  const have = new Set(owned);
  const ok = saved.every((id) => typeof id === "string" && EMOTES.some((e) => e.id === id && (e.source === "starter" || have.has(id))));
  return ok ? (saved as string[]) : DEFAULT_FAN;
}

/**
 * The Fan's limit (FAN.maxPerWindow in FAN.windowMs) as a sliding window. The sender's button and the
 * receiver both use it: an opponent who gets round their own button still shows at most this many.
 */
export function createEmoteLimiter(max: number = FAN.maxPerWindow, windowMs: number = FAN.windowMs) {
  let sent: number[] = [];
  return {
    /** Records one at `now` and says yes, or says no and records nothing. */
    take(now: number): boolean {
      sent = sent.filter((t) => now - t < windowMs);
      if (sent.length >= max) return false;
      sent.push(now);
      return true;
    },
    /** When the next one is allowed (now, or when the oldest leaves the window). */
    nextAt(now: number): number {
      const live = sent.filter((t) => now - t < windowMs);
      return live.length < max ? now : live[0] + windowMs;
    },
  };
}

/**
 * The Fan's limit for many senders at once (the server keys it by match and seat). An entry leaves
 * once a whole window passes without a send, so it holds only the last window's senders.
 */
export function createFanGate(max: number = FAN.maxPerWindow, windowMs: number = FAN.windowMs) {
  const entries = new Map<string, { limiter: ReturnType<typeof createEmoteLimiter>; last: number }>();
  return {
    /** Takes one send for `key` at `now`: 0 when allowed, else the ms until the next one is. */
    take(key: string, now: number): number {
      for (const [k, e] of entries) if (now - e.last >= windowMs) entries.delete(k);
      const entry = entries.get(key) ?? { limiter: createEmoteLimiter(max, windowMs), last: now };
      entries.set(key, entry);
      if (!entry.limiter.take(now)) return entry.limiter.nextAt(now) - now;
      entry.last = now;
      return 0;
    },
    get size(): number {
      return entries.size;
    },
  };
}

export type FanGate = ReturnType<typeof createFanGate>;

/** The Bow: after a match either player can bow; if both do, each earns Festival Points (economy.ts FESTIVAL_POINTS.bothBow). */
export const BOW = {
  id: "bow",
  text: "Bow",
  /** How long after the result the bow stays offered. */
  windowMs: 8_000,
} as const;

// Festival Events (PLAN 4.1): one rule twist at a time, each running for EVENT_DAYS before the next.
// The server reads `eventAt` when it makes an event match and copies the id into MatchRules.event;
// the engine reads that id only through `eventKit`, so a stored match keeps the rules it began with.
import { autoChoice, applyDraftPick, createDraft, draftHands, isDraftDone } from "../draft";
import { mergeTraits, type BattleKit } from "../turns";
import type { Hand } from "../types";

export type EventId = "twin-blades" | "typhoon" | "lantern";

export interface EventDef {
  id: EventId;
  name: string;
  /** One plain sentence: what is different. */
  line: string;
  /** Kept by winning one duel of the event (a cosmetic part or emote id). */
  cosmetic: string;
  /** Twin Blades deals both players the same hand at Level 1, Gilded; the others bring their own. */
  twinHand: boolean;
}

export const EVENTS: Readonly<Record<EventId, EventDef>> = {
  "twin-blades": {
    id: "twin-blades",
    name: "Twin Blades",
    line: "Both players get the same hand, cards at tournament Level 6 and Gilded (25 health). Only your reads differ.",
    cosmetic: "wfin-sakura",
    twinHand: true,
  },
  typhoon: {
    id: "typhoon",
    name: "Typhoon",
    line: "Every card rests half as long, rounded up. Bring your own hand.",
    cosmetic: "pose-lion",
    twinHand: false,
  },
  lantern: {
    id: "lantern",
    name: "Lantern Night",
    line: "Every weapon also heals you 1 when it deals damage. Bring your own hand.",
    cosmetic: "mask-hyottoko",
    twinHand: false,
  },
};

/** The order the events come round in. */
export const EVENT_ORDER: readonly EventId[] = ["twin-blades", "typhoon", "lantern"];
/** Three days each: a weekend's worth, so every event comes round about twice a month. */
export const EVENT_DAYS = 3;
const EVENT_MS = EVENT_DAYS * 86_400_000;
/** Monday 2026-10-26 00:00 UTC, when the first event (Twin Blades) began. */
export const EVENT_EPOCH_MS = Date.UTC(2026, 9, 26);
/** Lantern Night's heal per damaging swing: 1 keeps fights near their usual length (more stalls them to the cap). */
const LANTERN_DRAIN = 1;

export interface EventWindow {
  event: EventId;
  startsAt: number;
  endsAt: number;
}

/** The event running at `ms` (server epoch ms). Before the epoch the rotation runs backwards the same way. */
export function eventAt(ms: number): EventWindow {
  const n = Math.floor((ms - EVENT_EPOCH_MS) / EVENT_MS);
  const i = ((n % EVENT_ORDER.length) + EVENT_ORDER.length) % EVENT_ORDER.length;
  const startsAt = EVENT_EPOCH_MS + n * EVENT_MS;
  return { event: EVENT_ORDER[i], startsAt, endsAt: startsAt + EVENT_MS };
}

/** The kit as the event changes it. Twin Blades changes the hands, not the cards, so its kit is as is. */
export function eventKit(event: EventId | null | undefined, kit: BattleKit): BattleKit {
  if (event === "typhoon") {
    return { ...kit, cards: kit.cards.map((c) => (c ? { ...c, cooldown: Math.ceil(c.cooldown / 2) } : c)) };
  }
  if (event === "lantern") {
    return {
      ...kit,
      cards: kit.cards.map((c) => (c && c.kind === "weapon" ? { ...c, traits: mergeTraits([...c.traits, { t: "drain", n: LANTERN_DRAIN }]) } : c)),
    };
  }
  return kit;
}

/**
 * Twin Blades' shared hand: a Pick of Three draft from the match seed with the AI choosing every
 * round, so the hand is as balanced as a drafted one and the same seed always deals it again.
 */
export function twinHand(seed: string): Hand {
  let draft = createDraft("pick3", `${seed}:twin`);
  while (!isDraftDone(draft)) {
    const res = applyDraftPick(draft, "a", autoChoice(draft, "a"));
    if (res.error) throw new Error(`twinHand: ${res.error}`);
    const next = applyDraftPick(res.draft, "b", autoChoice(res.draft, "b"));
    if (next.error) throw new Error(`twinHand: ${next.error}`);
    draft = next.draft;
  }
  return draftHands(draft).a;
}

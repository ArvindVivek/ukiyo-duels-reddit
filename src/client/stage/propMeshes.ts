// The Blender prop for each card (public/assets/props/manifest.json, written by art/blender/props).
// A card names a mesh and an optional variant that recolors its roles, so several cards share one
// model. Models are in the same hand frame as propModels.ts, and are mounted the same way: a card
// whose model has not loaded yet is drawn with its family's graybox until it has.
import { Group } from "three";
import type { PropClass } from "./contracts";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { diceRoles } from "./dice";
import { finishRoles } from "./finish";
import { CAN_LOAD, loadGlb, restyle, trackLoad } from "./glb";
import { PROP_INFO, TIP } from "./propModels";
import { sharedToon } from "./toon";

export const PROP_MANIFEST_URL = "/assets/props/manifest.json";

interface MeshEntry {
  file: string;
  cls: PropClass;
}
interface CardEntry {
  mesh: string;
  variant: Readonly<Record<string, string>>;
}
export interface PropManifest {
  version: number;
  meshes: Readonly<Record<string, MeshEntry>>;
  cards: Readonly<Record<string, CardEntry>>;
  /** The always-there moves to the card they look like ("strike" is drawn as base-attack). */
  aliases: Readonly<Record<string, string>>;
}

let manifest: PropManifest | null = null;
let pending: Promise<PropManifest> | null = null;
/**
 * The manifest, and each model file, is asked for once a page. glb.ts forgets a failed load so a
 * later caller may retry, and the stage asks for the held card's model every frame while its
 * graybox stands in: asking again would refetch a missing file sixty times a second.
 */
let manifestAsk: Promise<PropManifest | null> | null = null;
const asked = new Set<string>();
const loaded = new Map<string, GLTF>();

export function loadPropManifest(): Promise<PropManifest> {
  pending ??= trackLoad(
    fetch(PROP_MANIFEST_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`props manifest ${r.status}`);
        return r.json() as Promise<PropManifest>;
      })
      .then((m) => (manifest = m)),
  );
  pending.catch(() => (pending = null));
  return pending;
}

/** For tests and the dev stage: use this manifest without fetching it (and forget past failures). */
export function setPropManifest(m: PropManifest | null): void {
  manifest = m;
  pending = m ? Promise.resolve(m) : null;
  manifestAsk = null;
  asked.clear();
  loaded.clear();
}

/** The manifest, fetched once; null if that failed (every card keeps its graybox). */
function askManifest(): Promise<PropManifest | null> {
  if (!CAN_LOAD) return Promise.resolve(manifest);
  manifestAsk ??= loadPropManifest().catch((e) => {
    console.warn("[stage] props manifest failed to load; keeping the graybox props", e);
    return null;
  });
  return manifestAsk;
}

/** A model file if it is in; the first ask starts its one load, and a failure keeps the graybox. */
function modelNow(file: string): GLTF | null {
  if (!asked.has(file) && CAN_LOAD) {
    asked.add(file);
    loadGlb(file).then(
      (g) => loaded.set(file, g),
      (e) => console.warn("[stage] prop failed to load; keeping the graybox", file, e),
    );
  }
  return loaded.get(file) ?? null;
}

/** The model and variant drawn for `card` (an always-there move resolves through `aliases`), or null. */
export function entryOf(m: PropManifest, card: string): { card: CardEntry; mesh: MeshEntry } | null {
  const c = m.cards[card] ?? m.cards[m.aliases[card] ?? ""];
  const mesh = c && m.meshes[c.mesh];
  return c && mesh ? { card: c, mesh } : null;
}

/** Start fetching the models of these cards, so they are in hand before the first swing. */
export function preloadCardProps(cards: readonly string[]): void {
  if (!CAN_LOAD || cards.length === 0) return;
  void askManifest().then((m) => {
    if (m) for (const c of cards) {
      const f = entryOf(m, c)?.mesh.file;
      if (f) modelNow(f);
    }
  });
}

/**
 * A fresh model of `card`'s prop, grip at the origin and turned for its mount, or null while its
 * manifest or file is still loading (and for a card with no model, which keeps the graybox). A
 * gear `finish` (finish.ts) repaints the parts it reaches over the card's own variant; on the
 * Loaded Dice pair it is the dice skin (dice.ts), so the held dice match the thrown ones.
 */
export function buildCardProp(card: string, finish: string | null = null): Group | null {
  if (!manifest) {
    void askManifest();
    return null;
  }
  const e = entryOf(manifest, card);
  if (!e) return null;
  const gltf = modelNow(e.mesh.file);
  if (!gltf) return null;
  const outer = new Group();
  outer.name = `prop:${card}`;
  const inner = gltf.scene.clone(true);
  if (PROP_INFO[e.mesh.cls].mount === "tip") inner.rotation.x = TIP;
  const coat = !finish ? undefined : e.mesh.cls === "dice" ? diceRoles(finish) : finishRoles(finish);
  restyle(inner, sharedToon, e.card.variant, coat);
  outer.add(inner);
  return outer;
}

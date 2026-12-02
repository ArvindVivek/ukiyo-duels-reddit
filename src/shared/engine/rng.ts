// Lifted from ukiyo@27cfd27 (rng.ts); diverges from Ukiyo on purpose (levels, Gilding, online duels).
/**
 * Seeded RNG for everything the engine randomizes (itineraries, dice, stop
 * draws). Seeding makes runs reproducible: the host persists the seed in
 * `rooms.state`, so a reload rebuilds the identical journey.
 */

export type Rng = () => number;

/** mulberry32 — tiny, fast, good-enough distribution for game use. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A fresh random 32-bit seed (the only place Math.random is allowed). */
export function randomSeed(): number {
  return (Math.random() * 0xffffffff) >>> 0;
}

/** Integer in [min, max] inclusive. */
export function rngInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function rngPick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

/** Fisher–Yates; returns a new array, input untouched. */
export function rngShuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A stream keyed by a match seed and labels: seededRng(seed, "turn", 3), seededRng(seed, "draft",
 * "a", 2). The same key always gives the same stream, so a turn resolves (and replays) without
 * any stored RNG state. The seed is a long hex string from the server; the key is folded to 128
 * bits with cyrb128, then sfc32 runs the stream.
 */
export function seededRng(seed: string, ...parts: (string | number)[]): Rng {
  const key = [seed, ...parts].join(":");
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < key.length; i++) {
    const k = key.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  let a = (h1 ^ h2 ^ h3 ^ h4) >>> 0, b = (h2 ^ h1) >>> 0, c = (h3 ^ h1) >>> 0, d = (h4 ^ h1) >>> 0;
  return () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const r = (t + d) | 0;
    c = (c + r) | 0;
    return (r >>> 0) / 4294967296;
  };
}

/** The dice for one turn of a match (turns count from 1). */
export function turnRng(seed: string, turn: number): Rng {
  return seededRng(seed, "turn", turn);
}

// The draft's card words (client/faces.ts): plain English, no engine terms, and no repeat of what
// the power and wait chips already say.
import { describe, expect, it } from 'vitest';
import { draftRows, startRun } from '../../src/shared/daily/run';
import { effectExtras, plainEffect, powerLine, slotFace, waitLine } from '../../src/client/faces';

/** Every card the draft offers over many days, each at the slot it would fill. */
function offered() {
  const seen = new Map<string, ReturnType<typeof slotFace>>();
  for (let d = 0; d < 80; d++) {
    draftRows(startRun(`text-${d}`)).forEach((r, slot) => r.pair.forEach((id) => seen.set(id, slotFace(id, slot))));
  }
  return [...seen.values()];
}

describe('draft card words', () => {
  it('turns a crit into a die roll and rests into waits', () => {
    expect(plainEffect('6 damage · crit on 5-6: 10 · then rests 5')).toBe('6 damage · roll 5 or 6: 10 · then waits 5');
    expect(plainEffect('crit on 6: 12')).toBe('roll a 6: 12');
  });

  it('never shows an engine term and never repeats the chips', () => {
    const faces = offered();
    expect(faces.length).toBeGreaterThan(10);
    for (const f of faces) {
      const words = [effectExtras(f) ?? '', powerLine(f) ?? '', waitLine(f), f.name].join(' | ');
      expect(words, f.name).not.toMatch(/\bcrit\b|\brests?\b/i);
      const extra = effectExtras(f) ?? '';
      expect(extra, f.name).not.toMatch(/then waits \d/i);
      if (f.value !== null) expect(extra.startsWith(`${f.value} damage`), f.name).toBe(false);
    }
  });
});

// The draft's card words (client/faces.ts): plain English, no engine terms, and no repeat of what
// the power and wait chips already say.
import { describe, expect, it } from 'vitest';
import { draftRows, startRun } from '../../src/shared/daily/run';
import { effectExtras, plainEffect, powerLine, slotFace, waitLine } from '../../src/client/faces';
import { waitWords } from '../../src/client/card/cardModel';
import { GILDED } from '../../src/shared/engine/content/gilded';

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

  it('says "wait" in every Gilded bonus and perk, never "rest"', () => {
    expect(waitWords("Blocking a whole blow makes the attacker's card rest 1 turn longer.")).toBe("Blocking a whole blow makes the attacker's card wait 1 more turn.");
    expect(waitWords("makes the attacker's card rest 3 turns longer")).toBe("makes the attacker's card wait 3 more turns");
    expect(waitWords('A crit makes it rest 1 turn less.')).toBe('A crit makes it wait 1 fewer turn.');
    expect(waitWords('Block a whole hit: the card they used rests 2 more.')).toBe('Block a whole hit: the card they used waits 2 more turns.');
    for (const g of Object.values(GILDED)) expect(waitWords(g.text), g.text).not.toMatch(/\brests?\b/i);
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

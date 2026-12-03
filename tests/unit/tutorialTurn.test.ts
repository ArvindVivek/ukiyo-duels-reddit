// How to play's scripted turn (client/tutorial/script.ts) is a real engine outcome: both sides
// Attack, each loses exactly what the Attack card shows, and the fight goes on.
import { describe, expect, it } from 'vitest';
import { RIVAL, YOU } from '../../src/shared/daily/run';
import { STRIKE_DAMAGE } from '../../src/shared/engine/turns';
import { TUTORIAL_TURN } from '../../src/client/tutorial/script';

describe('tutorial turn', () => {
  const { outcome, maxHp, hands } = TUTORIAL_TURN;

  it('costs each side what the Attack card shows', () => {
    expect(maxHp.rival - outcome.hp[RIVAL]).toBe(STRIKE_DAMAGE);
    expect(maxHp.you - outcome.hp[YOU]).toBe(STRIKE_DAMAGE);
    expect(outcome.over).toBe(false);
  });

  it('comes from a full draft', () => {
    expect(hands.you).toHaveLength(6);
    expect(hands.rival).toHaveLength(6);
    expect(outcome.events.length).toBeGreaterThan(0);
  });
});

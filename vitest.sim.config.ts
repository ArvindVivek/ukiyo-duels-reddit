import { defineConfig } from 'vitest/config';

// The balance sims (`npm run sim`): thousands of seeded duels, so they get a long timeout and run
// outside the unit suite.
export default defineConfig({
  test: {
    include: ['tests/sim/**/*.sim.ts'],
    environment: 'node',
    testTimeout: 30 * 60_000,
    reporters: ['default'],
  },
});

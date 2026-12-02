import { defineConfig } from 'vitest/config';

// Unit tests only. The balance sims are slow and live in vitest.sim.config.ts (`npm run sim`).
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});

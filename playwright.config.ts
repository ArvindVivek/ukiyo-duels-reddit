import { defineConfig } from '@playwright/test';

// The built client against a mocked /api (tests/e2e/mockApi.ts), at a phone, a small phone, Reddit's
// desktop pop-up (its game area is about 717x640) and a laptop. Run `npm run build` first;
// `npm run test:e2e` does both.
// E2E_PORT lets two worktrees run their specs at once without one reusing the other's server.
const port = Number(process.env.E2E_PORT ?? 4317);

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: `http://localhost:${port}` },
  webServer: { command: 'node tests/e2e/serve.mjs', port, reuseExistingServer: true },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true } },
    { name: 'small', use: { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, hasTouch: true } },
    { name: 'popup', use: { viewport: { width: 717, height: 640 }, deviceScaleFactor: 2 } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 } },
  ],
});

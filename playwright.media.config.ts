import { defineConfig } from '@playwright/test';

// Devpost gallery capture only: `E2E_PORT=4541 npx playwright test --config playwright.media.config.ts`.
const port = Number(process.env.E2E_PORT ?? 4541);

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: /media\.capture\.ts/,
  timeout: 180_000,
  reporter: 'list',
  workers: 1,
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    launchOptions: { args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] },
  },
  webServer: { command: 'node tests/e2e/serve.mjs', port, reuseExistingServer: true },
});

import { defineConfig, devices } from '@playwright/test';

// The browser tests of the admin page, against scripts/dev-server.mjs: `npm run e2e:admin`, from the project's root.
// E2E_PORT lets two runs share one machine. ADMIN_SHOTS names a folder for pictures of each state.
const port = Number(process.env.E2E_PORT ?? 47401);
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 1),
  // The tests run on a shared machine that is often busy: a slow run is not a failed one.
  timeout: 120_000,
  expect: { timeout: 30_000 },
  use: { baseURL: origin, locale: 'en-GB', timezoneId: 'Asia/Kolkata' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  webServer: {
    command: `node scripts/dev-server.mjs --allow-local-host --port ${port}`,
    url: origin,
    reuseExistingServer: false,
  },
});

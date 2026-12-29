import { defineConfig, devices } from '@playwright/test';

// The browser tests of the admin page, against scripts/dev-server.mjs: `npm run e2e:admin`, from the project's root.
// E2E_PORT lets two runs share one machine. ADMIN_SHOTS names a folder for pictures of each state.
const port = Number(process.env.E2E_PORT ?? 47401);
const origin = `http://127.0.0.1:${port}`;
// The tests take place at one moment, chosen to be far from the end of a day, whatever the machine's clock says:
// the stand-in for Vercel is moved to it here, and each page in e2e/admin.spec.ts. Without this the figures of
// "today" depend on the hour at which the tests are run.
process.env.ADMIN_CLOCK_OFFSET ??= String(Date.parse('2026-12-29T15:20:00+05:30') - Date.now());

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
    command: `node scripts/dev-server.mjs --allow-local-host --port ${port} --clock-offset ${process.env.ADMIN_CLOCK_OFFSET}`,
    url: origin,
    reuseExistingServer: false,
  },
});

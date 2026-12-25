import { defineConfig, devices } from '@playwright/test';
import { patience } from './e2e/helpers/patience';

// E2E_PORT lets two runs share one machine, each from its own copy of the project.
const port = Number(process.env.E2E_PORT ?? 47322);
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  // The tests run on a shared machine that is often busy: a slow run is not a failed one, and
  // E2E_PATIENCE stretches these limits for when the machine is busier than they allow for.
  timeout: 120_000 * patience,
  expect: { timeout: 30_000 * patience },
  use: { baseURL: origin },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    // WebKit is Safari's engine. It is the nearest thing to Safari that runs off a Mac.
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  // Tests run against the production build, the only place the Content-Security-Policy is applied.
  // It is built with a licence key pair made for the run, so that a test can mint a key the site
  // accepts (`mintTestLicence` in e2e/helpers/licence.ts).
  webServer: {
    command: `npx tsx e2e/helpers/build-for-tests.ts && npx astro preview --host 127.0.0.1 --port ${port}`,
    url: origin,
    reuseExistingServer: false,
    timeout: 180_000 * patience,
  },
});

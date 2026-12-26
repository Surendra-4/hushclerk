import { defineConfig, devices } from '@playwright/test';
import { patience } from './e2e/helpers/patience';

// E2E_PORT lets two runs share one machine, each from its own copy of the project.
const port = Number(process.env.E2E_PORT ?? 47322);
const origin = `http://127.0.0.1:${port}`;

/** The tests for phones and tablets, which work by touch. */
const onDevices = '**/devices/**';

/**
 * What is not run in every browser is left out here, and not skipped in the file, so that a test that is
 * skipped always stands for something the machine lacks (ops/src/skipped.ts).
 *
 * The rules of accessibility are about the page and not the browser, and going through every state takes
 * minutes. Only Chromium is told the size of its letters as it starts, and lets its network and its
 * processor be slowed down.
 */
const inChromiumOnly = ['**/accessibility.spec.ts', '**/room.spec.ts', '**/slow-network.spec.ts'];
/** Safari leaves links out of the Tab key's way unless its settings say otherwise, and so does its engine here. */
const notInSafari = '**/keyboard.spec.ts';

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
    { name: 'chromium', use: devices['Desktop Chrome'], testIgnore: onDevices },
    { name: 'firefox', use: devices['Desktop Firefox'], testIgnore: [onDevices, ...inChromiumOnly] },
    // WebKit is Safari's engine. It is the nearest thing to Safari that runs off a Mac.
    { name: 'webkit', use: devices['Desktop Safari'], testIgnore: [onDevices, ...inChromiumOnly, notInSafari] },
    // The same engines with the size, the touch and the name of a phone and a tablet, and the tests for what
    // is different there. By themselves: `npm run e2e:devices -w site`. The keyboard on the screen, the bars
    // that come and go, the file dialog and what becomes of a download are the device's own, and only a real
    // one shows them.
    { name: 'android-phone', use: devices['Pixel 7'], testMatch: onDevices },
    { name: 'iphone', use: devices['iPhone 14'], testMatch: onDevices },
    { name: 'ipad', use: devices['iPad (gen 7)'], testMatch: onDevices },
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

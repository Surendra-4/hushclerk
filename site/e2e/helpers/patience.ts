/**
 * How many times longer than usual the browser tests wait. They run on a shared machine that is often
 * busy, and a slow run is not a failed one: E2E_PATIENCE=4 stretches the limits in playwright.config.ts
 * and every long wait a test sets for itself. A wait that is short on purpose, to prove that something
 * happens at once, stays as it is.
 */
// Set to nothing, it counts as not set.
const asked = process.env.E2E_PATIENCE || '1';

export const patience = Number(asked);

// Zero would mean no limit at all, and a test that hangs would hold the run for good.
if (!Number.isFinite(patience) || patience <= 0) {
  throw new Error(`E2E_PATIENCE must be a number above 0, not "${asked}"`);
}

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { License, LicenseKeyPair, LicensePlan, ProductId } from '@odt/license';
import { mintLicenseKey } from '@odt/license/mint';

/**
 * Where the key pair of the site under test is kept. build-for-tests.ts makes a new pair for every
 * run and builds the site with its public half. The folder is never committed.
 */
export const testKeyFile = fileURLToPath(new URL('../../.tmp/test-licence-keys.json', import.meta.url));

const DAY = 86_400;

/** How long each plan runs, in seconds. A lifetime licence has no end. */
const planLength: Record<LicensePlan, number | null> = {
  lifetime: null,
  year: 365 * DAY,
  month: 30 * DAY,
  week: 7 * DAY,
};

/**
 * A licence key that the site under test accepts, for the given tools ('all' for every tool).
 * `bought` is when it was issued, now unless given: a week pass bought a month ago is a genuine
 * key that has run out.
 */
export async function mintTestLicence(
  products: (ProductId | 'all')[],
  plan: LicensePlan = 'lifetime',
  bought: Date = new Date(),
): Promise<string> {
  const { privateKey } = JSON.parse(await readFile(testKeyFile, 'utf8')) as LicenseKeyPair;
  const issuedAt = Math.floor(bought.getTime() / 1000);
  const length = planLength[plan];
  const license: License = {
    id: 'TEST-0001',
    products,
    plan,
    issuedAt,
    expiresAt: length === null ? null : issuedAt + length,
  };
  return mintLicenseKey(privateKey, license);
}

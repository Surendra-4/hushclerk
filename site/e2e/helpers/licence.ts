import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PLAN_DAYS } from '@odt/license';
import type { License, LicenseKeyPair, LicensePlan, ProductId } from '@odt/license';
import { mintLicenseKey } from '@odt/license/mint';

/**
 * Where the key pair of the site under test is kept. build-for-tests.ts makes a new pair for every
 * run and builds the site with its public half. The folder is never committed.
 */
export const testKeyFile = fileURLToPath(new URL('../../.tmp/test-licence-keys.json', import.meta.url));

const DAY = 86_400;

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
  const license: License = {
    id: 'TEST-0001',
    products,
    plan,
    issuedAt,
    expiresAt: plan === 'lifetime' ? null : issuedAt + PLAN_DAYS[plan] * DAY,
  };
  return mintLicenseKey(privateKey, license);
}

/**
 * Builds the site for the browser tests. Paid features need a licence key, and a key is only good
 * against the public key built into the site. So each run gets a key pair of its own: the public
 * half goes into the build, and the private half is kept beside it for `mintTestLicence`. Nothing
 * here is a real key, and nothing is committed.
 *
 * The plans get checkout addresses, which lead nowhere and are never opened. The year has one in
 * dollars only, so that a test meets both a plan that is on sale and one that is not yet, and sees
 * that what is on sale in one currency says nothing about the other.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { generateKeyPair } from '@odt/license/mint';
import { testKeyFile } from './licence';
import { TEST_ONLY_REFUNDS } from './test-refunds';

const checkout = {
  PUBLIC_CHECKOUT_WEEK_USD: 'https://checkout.example/week-usd',
  PUBLIC_CHECKOUT_WEEK_INR: 'https://checkout.example/week-inr',
  PUBLIC_CHECKOUT_MONTH_USD: 'https://checkout.example/month-usd',
  PUBLIC_CHECKOUT_MONTH_INR: 'https://checkout.example/month-inr',
  PUBLIC_CHECKOUT_YEAR_USD: 'https://checkout.example/year-usd',
  PUBLIC_CHECKOUT_YEAR_INR: '',
  // The tests need buy buttons whether or not the owner has confirmed the prices.
  ALLOW_PROVISIONAL_PRICES_ON_SALE: '1',
  // Nor can a build sell without a word on refunds. This is for these made-up addresses and no others.
  PUBLIC_TEST_ONLY_REFUND_STATEMENT: TEST_ONLY_REFUNDS,
};

const keys = await generateKeyPair();
await mkdir(dirname(testKeyFile), { recursive: true });
await writeFile(testKeyFile, JSON.stringify(keys), { mode: 0o600 });

const build = spawnSync('npm', ['run', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, ...checkout, PUBLIC_LICENSE_PUBLIC_KEY: keys.publicKey },
});
process.exitCode = build.status ?? 1;

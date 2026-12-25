import { createPrivateKey, createPublicKey } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import type { License, LicensePlan } from '../src/api';
import { isExpired } from '../src/entitles';
import { LicenseError, PLAN_DAYS, verifyLicenseKey } from '../src/index';
import { parseLicenseKey } from '../src/key-format';
import { generateKeyPair, mintLicenseKey } from '../src/mint';
import { isPlan, isProduct } from '../src/payload';

const USAGE = `Usage: npx tsx packages/license/scripts/license.ts <command>

Commands:
  keygen --out <private-key-file>
      Create the seller's key pair. The private key is written to the file (mode 600; an
      existing file is never overwritten). The public key, which the site needs, is printed.

  public --key <private-key-file>
      Print the public key that belongs to a private key, as keygen did.

  mint --key <private-key-file> --product <product>[,<product>...] --plan <plan> [--days <n>]
      Print a new license key.
        product   replace, access, mail, xer, payslip, or all for every tool
        plan      week (${PLAN_DAYS.week} days), month (${PLAN_DAYS.month} days), year (${PLAN_DAYS.year} days) or lifetime (never expires)
        --days    how long the key lasts, in place of the days of its plan

  inspect <license-key> [--public <public-key>]
      Show what a key grants and, given the public key, whether it is genuine.

Exit status:
  0  done; for inspect, the key is well-formed, in date and (with --public) genuine
  1  failed; for inspect, the key is malformed, expired or not genuine
  2  the arguments are wrong`;

const SECONDS_PER_DAY = 86_400;

/** Crockford's base32 has no I, L, O or U, so an id read out loud is not mistaken for digits. */
const ID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

class UsageError extends Error {}

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

/** Explanations go to stderr, so that `$(... mint ...)` captures the key and nothing else. */
function note(text: string): void {
  process.stderr.write(`${text}\n`);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A key sent in by a stranger can carry anything in its id, and its signature may never be
 * checked: control and format characters are shown as escapes, so that they can neither drive
 * the terminal nor start a line that passes for the tool's own.
 */
function printable(text: string): string {
  return text.replace(
    /[\p{C}\p{Zl}\p{Zp}]/gu,
    (character) => `\\u{${(character.codePointAt(0) ?? 0).toString(16)}}`,
  );
}

function parse<T extends ParseArgsConfig>(config: T) {
  try {
    return parseArgs(config);
  } catch (error) {
    throw new UsageError(messageOf(error));
  }
}

function required(value: string | undefined, flag: string): string {
  if (value === undefined || value === '') throw new UsageError(`${flag} is required`);
  return value;
}

async function keygen(args: string[]): Promise<number> {
  const { values } = parse({ args, options: { out: { type: 'string' } } });
  const out = required(values.out, '--out <private-key-file>');
  const { publicKey, privateKey } = await generateKeyPair();
  try {
    // 'wx' creates the file or fails, in one step: nothing can slip in between check and write.
    await writeFile(out, `${privateKey}\n`, { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      throw new Error(`${out} already exists and was left as it is. Choose another file name.`);
    }
    throw error;
  }
  note(`Private key written to ${out}.`);
  note('Keep it secret, backed up and out of the repository: whoever holds it can mint license');
  note('keys, and without it no new keys can be made for the public key below.');
  note('');
  note('Public key, to build into the site:');
  print(publicKey);
  return 0;
}

async function publicKeyOf(args: string[]): Promise<number> {
  const { values } = parse({ args, options: { key: { type: 'string' } } });
  const keyFile = required(values.key, '--key <private-key-file>');
  const key = Buffer.from(await readFile(keyFile, 'utf8'), 'base64');
  let publicKey;
  try {
    publicKey = createPublicKey(createPrivateKey({ key, format: 'der', type: 'pkcs8' }));
  } catch {
    // Answered below, with a private key of another kind.
  }
  if (publicKey?.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw notAPrivateKey(keyFile);
  print(publicKey.export({ format: 'der', type: 'spki' }).toString('base64'));
  return 0;
}

function notAPrivateKey(keyFile: string): Error {
  return new Error(`${keyFile} does not hold a private key written by keygen`);
}

async function mint(args: string[]): Promise<number> {
  const { values } = parse({
    args,
    options: {
      key: { type: 'string' },
      product: { type: 'string' },
      plan: { type: 'string' },
      days: { type: 'string' },
    },
  });
  const keyFile = required(values.key, '--key <private-key-file>');
  const products = productList(required(values.product, '--product'));
  const plan = required(values.plan, '--plan');
  if (!isPlan(plan)) throw new UsageError(`Unknown plan "${plan}": choose week, month, year or lifetime`);
  const days = daysToLive(plan, values.days);

  const privateKey = await readFile(keyFile, 'utf8');
  const issuedAt = Math.floor(Date.now() / 1000);
  const license: License = {
    id: newLicenseId(),
    products,
    plan,
    issuedAt,
    expiresAt: days === null ? null : issuedAt + days * SECONDS_PER_DAY,
  };
  let key: string;
  try {
    key = await mintLicenseKey(privateKey, license);
  } catch (error) {
    // The license is made of the arguments alone, so a license refused is an argument refused.
    if (error instanceof LicenseError) throw new UsageError(error.message);
    if (error instanceof TypeError) throw notAPrivateKey(keyFile);
    throw error;
  }
  note(describe(license, new Date()));
  note('');
  print(key);
  return 0;
}

function productList(flag: string): License['products'] {
  const products: License['products'] = [];
  for (const name of new Set(flag.split(','))) {
    if (!isProduct(name)) {
      throw new UsageError(
        `Unknown product "${name}": choose from replace, access, mail, xer, payslip, all`,
      );
    }
    products.push(name);
  }
  return products;
}

function daysToLive(plan: LicensePlan, flag: string | undefined): number | null {
  if (plan === 'lifetime') {
    // Ignoring the flag would hand out a key for ever where a limited one was meant.
    if (flag !== undefined) {
      throw new UsageError('--days cannot be used with --plan lifetime, which never expires');
    }
    return null;
  }
  if (flag === undefined) return PLAN_DAYS[plan];
  if (!/^[1-9]\d*$/.test(flag)) {
    throw new UsageError(`--days must be a whole number of days, 1 or more, not "${flag}"`);
  }
  return Number(flag);
}

/** Twelve random symbols, 60 bits, grouped in fours: XXXX-XXXX-XXXX. */
function newLicenseId(): string {
  const random = crypto.getRandomValues(new Uint8Array(12));
  const symbols = Array.from(random, (byte) => ID_ALPHABET.charAt(byte % ID_ALPHABET.length));
  return symbols.join('').replace(/.{4}(?=.)/g, '$&-');
}

async function inspect(args: string[]): Promise<number> {
  const { values, positionals } = parse({
    args,
    options: { public: { type: 'string' } },
    allowPositionals: true,
  });
  const [key, ...extra] = positionals;
  if (key === undefined || extra.length > 0) {
    throw new UsageError('inspect takes exactly one license key');
  }

  const now = new Date();
  const { license } = parseLicenseKey(key);
  const genuine = values.public === undefined ? undefined : await isGenuine(key, values.public);
  print(describe(license, now));
  print(`Signature  ${signatureLine(genuine)}`);
  return genuine === false || isExpired(license, now) ? 1 : 0;
}

async function isGenuine(key: string, publicKey: string): Promise<boolean> {
  try {
    // At the epoch no key has expired yet, which leaves the signature as the only open question.
    await verifyLicenseKey(key, publicKey, new Date(0));
    return true;
  } catch (error) {
    if (error instanceof LicenseError && error.code === 'bad-signature') return false;
    if (error instanceof TypeError) {
      throw new UsageError('--public is not a public key printed by keygen');
    }
    throw error;
  }
}

function signatureLine(genuine: boolean | undefined): string {
  if (genuine === undefined) return 'not checked (pass --public <public-key> to check it)';
  if (genuine) return 'genuine';
  return 'NOT genuine: it was not made with the private key behind this public key';
}

function describe(license: License, now: Date): string {
  const expired = isExpired(license, now) ? ' (expired)' : '';
  return [
    `License    ${printable(license.id)}`,
    `Unlocks    ${license.products.join(', ')}`,
    `Plan       ${license.plan}`,
    `Issued     ${utc(license.issuedAt)}`,
    `Expires    ${license.expiresAt === null ? 'never' : utc(license.expiresAt) + expired}`,
  ].join('\n');
}

function utc(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
}

const COMMANDS = new Map([
  ['keygen', keygen],
  ['public', publicKeyOf],
  ['mint', mint],
  ['inspect', inspect],
]);

async function main(argv: string[]): Promise<number> {
  if (argv.includes('--help') || argv.includes('-h')) {
    print(USAGE);
    return 0;
  }
  const [command, ...args] = argv;
  if (command === undefined) throw new UsageError('No command given');
  const run = COMMANDS.get(command);
  if (run === undefined) throw new UsageError(`Unknown command "${command}"`);
  return run(args);
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  note(`error: ${printable(messageOf(error))}`);
  if (error instanceof UsageError) {
    note(`\n${USAGE}`);
    process.exitCode = 2;
  } else {
    process.exitCode = 1;
  }
}

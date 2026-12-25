import { execFile } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyLicenseKey } from '../src/index';
import type { License } from '../src/index';
import { mintLicenseKey } from '../src/mint';
import { DAY, ISSUED, signWithNode, SOLD, WEEK_PASS_FIELDS } from './helpers';

const TSX = createRequire(import.meta.url).resolve('tsx/cli');
const SCRIPT = fileURLToPath(new URL('../scripts/license.ts', import.meta.url));

/** Every run starts a Node process that compiles the script, which a busy machine does slowly. */
const TIMEOUT = 120_000;

const MINT = ['mint', '--key', 'seller.key', '--product', 'mail'];

const ID = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

interface Outcome {
  status: number;
  stdout: string;
  stderr: string;
}

let directory: string;
let keygen: Outcome;
let publicKey: string;
let privateKey: string;

/** Runs the tool the way `npx tsx packages/license/scripts/license.ts` does, in the temp folder. */
function run(...args: string[]): Promise<Outcome> {
  return new Promise((resolve, reject) => {
    const command = [TSX, SCRIPT, ...args];
    execFile(process.execPath, command, { cwd: directory }, (error, stdout, stderr) => {
      if (error === null) resolve({ status: 0, stdout, stderr });
      else if (typeof error.code === 'number') resolve({ status: error.code, stdout, stderr });
      else reject(error);
    });
  });
}

async function modeOf(file: string): Promise<number> {
  return (await stat(join(directory, file))).mode & 0o777;
}

function lifetime(id: string, products: License['products']): License {
  return { id, products, plan: 'lifetime', issuedAt: ISSUED, expiresAt: null };
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'odt-license-'));
  keygen = await run('keygen', '--out', 'seller.key');
  publicKey = keygen.stdout.trim();
  privateKey = await readFile(join(directory, 'seller.key'), 'utf8');
}, TIMEOUT);

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('license keygen', { concurrent: true, timeout: TIMEOUT }, () => {
  it('writes the private key for its owner alone and prints only the public key', async () => {
    const license = lifetime('T3ST-0000-0003', ['all']);
    const key = await mintLicenseKey(privateKey, license);

    expect(keygen.status).toBe(0);
    expect(await modeOf('seller.key')).toBe(0o600);
    expect(keygen.stdout).toMatch(/^[A-Za-z0-9+/]+=*\n$/);
    expect(keygen.stdout + keygen.stderr).not.toContain(privateKey.trim());
    expect(await verifyLicenseKey(key, publicKey)).toEqual(license);
  });

  it('refuses to overwrite a file that exists', async () => {
    const again = await run('keygen', '--out', 'seller.key');

    expect(again).toMatchObject({ status: 1, stdout: '' });
    expect(again.stderr).toContain('seller.key already exists');
    expect(await readFile(join(directory, 'seller.key'), 'utf8')).toBe(privateKey);
    expect(await modeOf('seller.key')).toBe(0o600);
  });
});

describe('license public', { concurrent: true, timeout: TIMEOUT }, () => {
  it('prints the public key that keygen printed, and nothing else', async () => {
    expect(await run('public', '--key', 'seller.key')).toEqual({ status: 0, stdout: keygen.stdout, stderr: '' });
  });

  it('fails when the file holds the public key', async () => {
    await writeFile(join(directory, 'wrong-half.key'), keygen.stdout);

    expect(await run('public', '--key', 'wrong-half.key')).toEqual({
      status: 1,
      stdout: '',
      stderr: 'error: wrong-half.key does not hold a private key written by keygen\n',
    });
  });

  it('fails for a private key on another curve', async () => {
    const { privateKey: other } = generateKeyPairSync('ec', { namedCurve: 'P-384' });
    await writeFile(join(directory, 'other.key'), other.export({ format: 'der', type: 'pkcs8' }).toString('base64'));

    expect(await run('public', '--key', 'other.key')).toMatchObject({ status: 1, stdout: '' });
  });
});

describe('license mint', { concurrent: true, timeout: TIMEOUT }, () => {
  it('prints a key, and nothing else, that the site accepts', async () => {
    const before = Math.floor(Date.now() / 1000);
    const minted = await run(...MINT, '--plan', 'week');
    const after = Math.floor(Date.now() / 1000);

    expect(minted.status).toBe(0);
    expect(minted.stdout).toMatch(/^ODT1\.[\w-]+\.[\w-]+\n$/);
    const license = await verifyLicenseKey(minted.stdout, publicKey);
    expect(license).toMatchObject({ products: ['mail'], plan: 'week' });
    expect(license.id).toMatch(ID);
    expect(license.issuedAt).toBeGreaterThanOrEqual(before);
    expect(license.issuedAt).toBeLessThanOrEqual(after);
    expect(license.expiresAt).toBe(license.issuedAt + 7 * DAY);
  });

  it.each<[string, string, number | null]>([
    ['--plan month', '31 days', 31],
    ['--plan year', '366 days', 366],
    ['--plan lifetime', 'for ever', null],
    ['--plan week --days 30', '30 days', 30],
    ['--plan year --days 1', '1 day', 1],
  ])('with %s makes a key that lasts %s', async (flags, _span, days) => {
    const minted = await run(...MINT, ...flags.split(' '));
    const license = await verifyLicenseKey(minted.stdout, publicKey);

    expect(license.plan).toBe(flags.split(' ')[1]);
    expect(license.expiresAt).toBe(days === null ? null : license.issuedAt + days * DAY);
  });

  it('takes several products, each once, and gives every key its own id', async () => {
    const mint = ['mint', '--key', 'seller.key', '--plan', 'lifetime', '--product'];
    const [several, everything] = await Promise.all([
      run(...mint, 'xer,replace,xer'),
      run(...mint, 'all'),
    ]);
    const first = await verifyLicenseKey(several.stdout, publicKey);
    const second = await verifyLicenseKey(everything.stdout, publicKey);

    expect(first.products).toEqual(['xer', 'replace']);
    expect(second.products).toEqual(['all']);
    expect(first.id).not.toBe(second.id);
  });

  it('fails when the key file is missing', async () => {
    const outcome = await run('mint', '--key', 'none.key', '--product', 'mail', '--plan', 'week');

    expect(outcome).toMatchObject({ status: 1, stdout: '' });
    expect(outcome.stderr).toMatch(/^error: .*none\.key/);
  });

  it('fails when the key file holds something other than a private key', async () => {
    await writeFile(join(directory, 'public.key'), `${publicKey}\n`);
    const outcome = await run('mint', '--key', 'public.key', '--product', 'mail', '--plan', 'week');

    expect(outcome).toEqual({
      status: 1,
      stdout: '',
      stderr: 'error: public.key does not hold a private key written by keygen\n',
    });
  });
});

describe('license inspect', { concurrent: true, timeout: TIMEOUT }, () => {
  const expired: License = {
    id: 'T3ST-0000-0004',
    products: ['access', 'payslip'],
    plan: 'week',
    issuedAt: 1_700_000_000,
    expiresAt: 1_700_000_000 + 7 * DAY,
  };

  it('shows what a key grants and confirms that it is genuine', async () => {
    const key = await mintLicenseKey(privateKey, lifetime('T3ST-0000-0005', ['xer', 'mail']));

    expect(await run('inspect', key, '--public', publicKey)).toEqual({
      status: 0,
      stderr: '',
      stdout: [
        'License    T3ST-0000-0005',
        'Unlocks    xer, mail',
        'Plan       lifetime',
        'Issued     2027-01-15 08:00:00 UTC',
        'Expires    never',
        'Signature  genuine',
        '',
      ].join('\n'),
    });
  });

  it('reads a key without the public key, wrapped as a mail client leaves it', async () => {
    const shown = await run('inspect', SOLD.lifetimeKey.replace(/.{50}/g, '$&\n'));

    expect(shown.status).toBe(0);
    expect(shown.stdout).toContain(`License    ${SOLD.lifetime.id}`);
    expect(shown.stdout).toContain('Unlocks    all');
    expect(shown.stdout).toContain('Signature  not checked');
  });

  it('exits with 1 for a key signed by someone else', async () => {
    const shown = await run('inspect', SOLD.lifetimeKey, '--public', publicKey);

    expect(shown.status).toBe(1);
    expect(shown.stdout).toContain(`License    ${SOLD.lifetime.id}`);
    expect(shown.stdout).toContain('Signature  NOT genuine');
  });

  it('exits with 1 for a genuine key that has expired', async () => {
    const key = await mintLicenseKey(privateKey, expired);
    const shown = await run('inspect', key, '--public', publicKey);

    expect(shown.status).toBe(1);
    expect(shown.stdout).toContain('Expires    2023-11-21 22:13:20 UTC (expired)');
    expect(shown.stdout).toContain('Signature  genuine');
  });

  it('exits with 1 for an expired key even when the signature goes unchecked', async () => {
    const shown = await run('inspect', await mintLicenseKey(privateKey, expired));

    expect(shown.status).toBe(1);
    expect(shown.stdout).toContain('(expired)');
  });

  it('exits with 1 for text that is not a key', async () => {
    const shown = await run('inspect', SOLD.lifetimeKey.slice(0, -3));

    expect(shown).toMatchObject({ status: 1, stdout: '' });
    expect(shown.stderr).toMatch(/^error: /);
    expect(shown.stderr).not.toContain('Usage:');
  });

  it('shows control characters in an id as escapes, so that it cannot fake a line', async () => {
    const id = 'A\u001B[2J\nSignature  genuine\u202E';
    const shown = await run('inspect', await mintLicenseKey(privateKey, lifetime(id, ['all'])));

    expect(shown.stdout.split('\n')).toEqual([
      'License    A\\u{1b}[2J\\u{a}Signature  genuine\\u{202e}',
      'Unlocks    all',
      'Plan       lifetime',
      'Issued     2027-01-15 08:00:00 UTC',
      'Expires    never',
      'Signature  not checked (pass --public <public-key> to check it)',
      '',
    ]);
  });

  it('shows control characters in an error as escapes', async () => {
    const payload = JSON.stringify({ ...WEEK_PASS_FIELDS, pr: ['\u009B31mmail'] });
    const shown = await run('inspect', signWithNode(privateKey, payload));

    expect(shown).toEqual({
      status: 1,
      stdout: '',
      stderr: 'error: Unknown product "\\u{9b}31mmail"\n',
    });
  });
});

describe('license', { concurrent: true, timeout: TIMEOUT }, () => {
  it('prints its usage for --help', async () => {
    const help = await run('--help');

    expect(help).toMatchObject({ status: 0, stderr: '' });
    expect(help.stdout).toContain('Usage: npx tsx packages/license/scripts/license.ts <command>');
    expect(help.stdout).toContain('keygen --out <private-key-file>');
    expect(help.stdout).toContain('public --key <private-key-file>');
    expect(help.stdout).toContain('mint --key <private-key-file>');
    expect(help.stdout).toContain('week (7 days), month (31 days), year (366 days) or lifetime');
    expect(help.stdout).toContain('inspect <license-key>');
    expect(help.stdout).toContain('Exit status:');
  });

  it.each<[string, string[]]>([
    ['no command', []],
    ['an unknown command', ['sign']],
    ['keygen without --out', ['keygen']],
    ['public without --key', ['public']],
    ['mint without --key', ['mint', '--product', 'mail', '--plan', 'week']],
    ['mint without --product', ['mint', '--key', 'seller.key', '--plan', 'week']],
    ['mint without --plan', MINT],
    [
      'mint with an unknown product',
      ['mint', '--key', 'seller.key', '--product', 'pdf', '--plan', 'week'],
    ],
    ['mint with an unknown plan', [...MINT, '--plan', 'day']],
    ['mint with --days 0', [...MINT, '--plan', 'week', '--days', '0']],
    ['mint with --days that is not a number', [...MINT, '--plan', 'week', '--days', 'seven']],
    ['mint with --days past the year 9999', [...MINT, '--plan', 'year', '--days', '9999999']],
    ['mint with --days on a lifetime plan', [...MINT, '--plan', 'lifetime', '--days', '30']],
    ['inspect without a key', ['inspect']],
    ['inspect with two keys', ['inspect', SOLD.lifetimeKey, SOLD.weekKey]],
    ['inspect with a public key that is not one', ['inspect', SOLD.lifetimeKey, '--public', 'x']],
  ])('exits with 2 and its usage for %s', async (_what, args) => {
    const outcome = await run(...args);

    expect(outcome).toMatchObject({ status: 2, stdout: '' });
    expect(outcome.stderr).toMatch(/^error: /);
    expect(outcome.stderr).toContain('Usage:');
  });

  it('exits with 2 and writes no key file for keygen with a flag it does not know', async () => {
    const outcome = await run('keygen', '--out', 'unwanted.key', '--force');

    expect(outcome).toMatchObject({ status: 2, stdout: '' });
    await expect(stat(join(directory, 'unwanted.key'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

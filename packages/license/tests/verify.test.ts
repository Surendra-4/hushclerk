import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PLAN_DAYS, verifyLicenseKey } from '../src/index';
import type { License, LicenseKeyPair } from '../src/index';
import { generateKeyPair, mintLicenseKey } from '../src/mint';
import {
  at,
  DAY,
  expectLicenseError,
  ISSUED,
  signWithNode,
  SOLD,
  WEEK_PASS,
  WEEK_PASS_FIELDS,
} from './helpers';

const PRODUCTS = ['replace', 'access', 'mail', 'xer', 'payslip', 'all'] as const;
/** Every plan, with the days its keys run. A lifetime key has no end. */
const PLANS = [
  ['lifetime', null],
  ['year', PLAN_DAYS.year],
  ['month', PLAN_DAYS.month],
  ['week', PLAN_DAYS.week],
] as const;
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

let seller: LicenseKeyPair;
let stranger: LicenseKeyPair;
let weekKey: string;

beforeAll(async () => {
  [seller, stranger] = await Promise.all([generateKeyPair(), generateKeyPair()]);
  weekKey = await mintLicenseKey(seller.privateKey, WEEK_PASS);
});

/** Checks a key against the seller's public key, on the day the test licenses were issued. */
function verify(key: string, now = at(ISSUED)): Promise<License> {
  return verifyLicenseKey(key, seller.publicKey, now);
}

function mint(license: License): Promise<string> {
  return mintLicenseKey(seller.privateKey, license);
}

function everyProductSet(): License['products'][] {
  const sets: License['products'][] = [];
  for (let mask = 1; mask < 1 << PRODUCTS.length; mask++) {
    sets.push(PRODUCTS.filter((_product, bit) => (mask & (1 << bit)) !== 0));
  }
  return sets;
}

function signatureOf(key: string): string {
  return key.slice(key.lastIndexOf('.') + 1);
}

/** The same key with fields of its payload replaced and its signature left alone. */
function withPayload(key: string, changes: Record<string, unknown>): string {
  const [prefix, payload = '', signature] = key.split('.');
  const fields: Record<string, unknown> = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const altered = Buffer.from(JSON.stringify({ ...fields, ...changes })).toString('base64url');
  return [prefix, altered, signature].join('.');
}

/** The payload of the week pass with some fields replaced, as JSON. */
function fields(changes: Record<string, unknown>): string {
  return JSON.stringify({ ...WEEK_PASS_FIELDS, ...changes });
}

function fieldsWithout(name: string): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(WEEK_PASS_FIELDS).filter(([field]) => field !== name)),
  );
}

function publicKeyOnCurve(namedCurve: string): string {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve });
  return publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
}

describe('the browser entry', () => {
  it('exports nothing that can sign a key', async () => {
    const entry = await import('../src/index');
    expect(Object.keys(entry).sort()).toEqual(['LicenseError', 'PLAN_DAYS', 'entitles', 'verifyLicenseKey']);
  });
});

describe('a genuine key', () => {
  it.each(PLANS)('for a %s plan gives back the license it was minted from', async (plan, days) => {
    const expiresAt = days === null ? null : ISSUED + days * DAY;
    for (const products of everyProductSet()) {
      const id = `${plan}:${products.join('+')}`;
      const license: License = { id, products, plan, issuedAt: ISSUED, expiresAt };
      expect(await verify(await mint(license))).toEqual(license);
    }
  });

  it('is accepted when another ECDSA implementation signed it', async () => {
    const key = signWithNode(seller.privateKey, JSON.stringify(WEEK_PASS_FIELDS));
    expect(await verify(key)).toEqual(WEEK_PASS);
  });

  it.each<[string, (key: string) => string]>([
    ['wrapped into lines', (key) => key.replace(/.{60}/g, '$&\r\n')],
    ['indented, with blank lines around it', (key) => `\n\n \t${key}  \n\n`],
    ['broken up by no-break spaces', (key) => key.replace(/.{40}/g, '$&\u00A0')],
    ['broken up by zero-width spaces', (key) => key.replace(/.{40}/g, '$&\u200B')],
    ['broken up by soft hyphens', (key) => key.replace(/.{40}/g, '$&\u00AD')],
    ['between direction marks', (key) => `\u202A${key}\u202C\u200E`],
    ['after a byte order mark', (key) => `\uFEFF${key}`],
    ['spaced out letter by letter', (key) => [...key].join(' ')],
  ])('is accepted when a mail client has left it %s', async (_how, mangle) => {
    expect(await verify(mangle(weekKey))).toEqual(WEEK_PASS);
  });

  it.each<[string, (key: string) => string]>([
    ['in quotation marks', (key) => `"${key}"`],
    ['in angle brackets', (key) => `<${key}>`],
    ['in the backticks of a code sample', (key) => `\`${key}\``],
    ['with words around it', (key) => `Your key: ${key} (thank you)`],
    ['before the full stop that ends a sentence', (key) => `The key is ${key}.`],
    ['before a full stop with the next sentence run on', (key) => `${key}.Thanks`],
    ['with the quote marks of a forwarded mail', (key) => `> ${key.replace(/.{60}/g, '$&\n> ')}`],
    ['with the frame a terminal draws where it wraps', (key) => `│ ${key.replace(/.{70}/g, '$& │\n│ ')} │`],
    ['after a sentence that names the prefix', (key) => `A key starts with "ODT1." Here is yours: ${key}`],
    ['with padding after its signature', (key) => `${key}==`],
    ['with more letters run on after it', (key) => `${key}AAAA`],
  ])('is found when it was pasted %s', async (_how, paste) => {
    expect(await verify(paste(weekKey))).toEqual(WEEK_PASS);
  });
});

describe('keys sold in the past', () => {
  it('still unlock a lifetime purchase today', async () => {
    expect(await verifyLicenseKey(SOLD.lifetimeKey, SOLD.publicKey)).toEqual(SOLD.lifetime);
  });

  it('still read as the week pass that was bought', async () => {
    const lastSecond = at(SOLD.week.expiresAt);
    const tooLate = at(SOLD.week.expiresAt, 1);
    expect(await verifyLicenseKey(SOLD.weekKey, SOLD.publicKey, lastSecond)).toEqual(SOLD.week);
    await expectLicenseError(verifyLicenseKey(SOLD.weekKey, SOLD.publicKey, tooLate), 'expired');
  });
});

describe('expiry', () => {
  it('leaves a key good through its last second and expired one millisecond later', async () => {
    const lastSecond = ISSUED + 7 * DAY;
    expect(await verify(weekKey, at(lastSecond, -1))).toEqual(WEEK_PASS);
    expect(await verify(weekKey, at(lastSecond))).toEqual(WEEK_PASS);
    await expectLicenseError(verify(weekKey, at(lastSecond, 1)), 'expired');
    await expectLicenseError(verify(weekKey, at(lastSecond + 365 * DAY)), 'expired');
  });

  it('is judged by the current time unless another is given', async () => {
    const now = Math.floor(Date.now() / 1000);
    const running: License = { ...WEEK_PASS, issuedAt: now - 6 * DAY, expiresAt: now + DAY };
    const over: License = { ...WEEK_PASS, issuedAt: now - 8 * DAY, expiresAt: now - DAY };
    expect(await verifyLicenseKey(await mint(running), seller.publicKey)).toEqual(running);
    await expectLicenseError(verifyLicenseKey(await mint(over), seller.publicKey), 'expired');
  });

  it('never comes for a lifetime key', async () => {
    const forever: License = { ...WEEK_PASS, plan: 'lifetime', expiresAt: null };
    const endOfTime = new Date('9999-12-31T23:59:59Z');
    expect(await verify(await mint(forever), endOfTime)).toEqual(forever);
  });

  it('is not what a forged key is turned down for', async () => {
    const forged = withPayload(weekKey, { pr: ['all'] });
    await expectLicenseError(verify(forged, at(ISSUED + 30 * DAY)), 'bad-signature');
  });
});

describe('a forged key', () => {
  it.each<[string, Record<string, unknown>]>([
    ['a week pass turned into a lifetime license', { pl: 'lifetime', ex: null }],
    ['an expiry pushed back by a year', { ex: ISSUED + 372 * DAY }],
    ['every tool unlocked instead of one', { pr: ['all'] }],
    ['a second tool added', { pr: ['mail', 'xer'] }],
    ['an earlier issue time', { ia: ISSUED - DAY }],
    ['the id of another key', { id: 'T3ST-0000-0002' }],
  ])('with %s has a bad signature', async (_what, changes) => {
    await expectLicenseError(verify(withPayload(weekKey, changes)), 'bad-signature');
  });

  it('with one bit of its signature flipped has a bad signature', async () => {
    const signature = Buffer.from(signatureOf(weekKey), 'base64url');
    signature.writeUInt8(signature.readUInt8(40) ^ 1, 40);
    const unsigned = weekKey.slice(0, weekKey.lastIndexOf('.'));
    const altered = `${unsigned}.${signature.toString('base64url')}`;
    await expectLicenseError(verify(altered), 'bad-signature');
  });

  it('signed with the private key of another pair has a bad signature', async () => {
    const foreign = await mintLicenseKey(stranger.privateKey, WEEK_PASS);
    const byStranger = (key: string) => verifyLicenseKey(key, stranger.publicKey, at(ISSUED));
    await expectLicenseError(verify(foreign), 'bad-signature');
    await expectLicenseError(byStranger(weekKey), 'bad-signature');
    expect(await byStranger(foreign)).toEqual(WEEK_PASS);
  });
});

describe('a malformed key', () => {
  it.each<[string, (key: string) => string]>([
    ['is empty', () => ''],
    ['is only white space', () => ' \r\n\t '],
    ['is ordinary text', () => 'please unlock everything'],
    ['has lost its prefix', (key) => key.slice('ODT1.'.length)],
    ['has its prefix in lower case', (key) => key.replace('ODT1', 'odt1')],
    ['has lost its signature', (key) => key.slice(0, key.lastIndexOf('.'))],
    ['has an empty signature', (key) => key.slice(0, key.lastIndexOf('.') + 1)],
    ['has an empty payload', (key) => `ODT1..${signatureOf(key)}`],
    ['uses other separators', (key) => key.replaceAll('.', ':')],
    ['has lost its last character', (key) => key.slice(0, -1)],
    ['has lost its last two characters', (key) => key.slice(0, -2)],
    ['is cut off in the middle', (key) => key.slice(0, 120)],
    ['ends in the ellipsis of a line that was cut', (key) => `${key.slice(0, 100)}…`],
    ['has only the words around it', () => 'Your key: (thank you)'],
    ['has a character from outside base64 in it', (key) => key.replace(/\.[\w-]/, '.*')],
  ])('is turned down when it %s', async (_how, damage) => {
    await expectLicenseError(verify(damage(weekKey)), 'malformed');
  });

  it('is turned down when it spells the right signature a second way', async () => {
    // 64 bytes leave four unused bits in the last base64 character, which decoders ignore.
    const lastCharacter = BASE64URL.charAt(BASE64URL.indexOf(weekKey.slice(-1)) + 1);
    const respelled = weekKey.slice(0, -1) + lastCharacter;
    expect(Buffer.from(signatureOf(respelled), 'base64url')).toEqual(
      Buffer.from(signatureOf(weekKey), 'base64url'),
    );
    await expectLicenseError(verify(respelled), 'malformed');
  });

  it('is turned down when it is spelled in standard base64', async () => {
    // "~" and "?" in the id put a "-" and a "_" into the payload, which base64 writes "+" and "/".
    const key = await mint({ ...WEEK_PASS, id: '~~~???' });
    const [, payload = ''] = key.split('.');
    expect(payload).toContain('-');
    expect(payload).toContain('_');
    expect(await verify(key)).toMatchObject({ id: '~~~???' });
    await expectLicenseError(verify(key.replaceAll('-', '+').replaceAll('_', '/')), 'malformed');
  });

  it('is turned down when it names another format version, signed or not', async () => {
    const key = signWithNode(seller.privateKey, JSON.stringify(WEEK_PASS_FIELDS), 'ODT2');
    await expectLicenseError(verify(key), 'malformed');
  });

  // Each payload below is signed with the seller's own key, so only its shape can be at fault.
  it.each<[string, string | Uint8Array]>([
    ['a byte that is not UTF-8 in its id', Buffer.from(fields({ id: 'T3ST-\u00FF' }), 'latin1')],
    ['text that is not JSON', 'week pass for mail'],
    ['JSON that is cut short', JSON.stringify(WEEK_PASS_FIELDS).slice(0, -1)],
    ['JSON null', 'null'],
    ['a JSON number', '42'],
    ['a JSON string', JSON.stringify(JSON.stringify(WEEK_PASS_FIELDS))],
    ['a JSON array', JSON.stringify([WEEK_PASS_FIELDS])],
    ['no id', fieldsWithout('id')],
    ['no products', fieldsWithout('pr')],
    ['no plan', fieldsWithout('pl')],
    ['no issue time', fieldsWithout('ia')],
    ['no expiry', fieldsWithout('ex')],
    ['a number for an id', fields({ id: 7 })],
    ['an empty id', fields({ id: '' })],
    ['one product that is not in a list', fields({ pr: 'mail' })],
    ['an empty list of products', fields({ pr: [] })],
    ['a product it does not know', fields({ pr: ['mail', 'pdf'] })],
    ['a product in capitals', fields({ pr: ['MAIL'] })],
    ['a product named like a built-in property', fields({ pr: ['toString'] })],
    ['a product that is not text', fields({ pr: [null] })],
    ['a product list inside a list', fields({ pr: [['mail']] })],
    ['a plan it does not know', fields({ pl: 'day' })],
    ['a plan in capitals', fields({ pl: 'Week' })],
    ['a plan named like a built-in property', fields({ pl: 'constructor' })],
    ['a plan that is not text', fields({ pl: 7 })],
    ['an issue time written as text', fields({ ia: String(ISSUED) })],
    ['an issue time with a fraction', fields({ ia: ISSUED + 0.5 })],
    ['an issue time before 1970', fields({ ia: -1 })],
    ['an issue time in milliseconds', fields({ ia: ISSUED * 1000 })],
    ['an issue time of null', fields({ ia: null })],
    ['an expiry written as text', fields({ ex: String(ISSUED + 7 * DAY) })],
    ['an expiry with a fraction', fields({ ex: ISSUED + 7 * DAY + 0.5 })],
    ['an expiry before 1970', fields({ ex: -1 })],
    ['an expiry in milliseconds', fields({ ex: (ISSUED + 7 * DAY) * 1000 })],
    ['an expiry that is true', fields({ ex: true })],
    ['a week plan that never expires', fields({ ex: null })],
    ['a month plan that never expires', fields({ pl: 'month', ex: null })],
    ['a year plan that never expires', fields({ pl: 'year', ex: null })],
    ['a lifetime plan that expires', fields({ pl: 'lifetime' })],
    ['a field it does not know', fields({ note: 'gift' })],
    ['the long field names', JSON.stringify(WEEK_PASS)],
  ])('is turned down when its payload has %s', async (_what, payload) => {
    await expectLicenseError(verify(signWithNode(seller.privateKey, payload)), 'malformed');
  });
});

describe('the public key', () => {
  it('may carry the line breaks of the file or setting it was kept in', async () => {
    const wrapped = `${seller.publicKey.replace(/.{64}/g, '$&\n')}\n`;
    expect(await verifyLicenseKey(weekKey, wrapped, at(ISSUED))).toEqual(WEEK_PASS);
  });

  it.each<[string, () => string]>([
    ['is empty', () => ''],
    ['is not base64', () => 'the public key goes here'],
    ['is cut short', () => seller.publicKey.slice(0, 60)],
    ['is the private key', () => seller.privateKey],
    ['is on another curve', () => publicKeyOnCurve('P-384')],
  ])('counts as a fault of the site, not of the license key, when it %s', async (_how, key) => {
    await expect(verifyLicenseKey(weekKey, key(), at(ISSUED))).rejects.toBeInstanceOf(TypeError);
  });
});

describe('a page without WebCrypto', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is told what is missing', async () => {
    // What a browser gives a page served over plain http: `crypto` without `subtle`.
    vi.stubGlobal('crypto', {});
    await expect(verify(weekKey)).rejects.toThrow(/https/);
  });
});

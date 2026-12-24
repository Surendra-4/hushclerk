import { createPrivateKey, createPublicKey, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { verifyLicenseKey } from '../src/index';
import type { License, LicenseKeyPair } from '../src/index';
import { generateKeyPair, mintLicenseKey } from '../src/mint';
import { at, DAY, expectLicenseError, ISSUED, WEEK_PASS, WEEK_PASS_FIELDS } from './helpers';

let seller: LicenseKeyPair;

beforeAll(async () => {
  seller = await generateKeyPair();
});

function nodePublicKey(): KeyObject {
  const der = Buffer.from(seller.publicKey, 'base64');
  return createPublicKey({ key: der, format: 'der', type: 'spki' });
}

function nodePrivateKey(): KeyObject {
  const der = Buffer.from(seller.privateKey, 'base64');
  return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
}

describe('generateKeyPair', () => {
  it('makes a P-256 pair as base64 SPKI and base64 PKCS#8', () => {
    expect(nodePublicKey().asymmetricKeyType).toBe('ec');
    expect(nodePublicKey().asymmetricKeyDetails).toEqual({ namedCurve: 'prime256v1' });
    expect(nodePrivateKey().asymmetricKeyDetails).toEqual({ namedCurve: 'prime256v1' });
    expect(createPublicKey(nodePrivateKey()).equals(nodePublicKey())).toBe(true);
    expect(Buffer.from(seller.publicKey, 'base64').toString('base64')).toBe(seller.publicKey);
    expect(Buffer.from(seller.privateKey, 'base64').toString('base64')).toBe(seller.privateKey);
  });

  it('makes a new pair every time', async () => {
    const other = await generateKeyPair();
    expect(other.publicKey).not.toBe(seller.publicKey);
    expect(other.privateKey).not.toBe(seller.privateKey);
  });
});

describe('mintLicenseKey', () => {
  it('writes ODT1.<payload>.<signature> around compact JSON with short names', async () => {
    const key = await mintLicenseKey(seller.privateKey, WEEK_PASS);
    const [prefix, payload = '', signature = '', ...rest] = key.split('.');

    expect(prefix).toBe('ODT1');
    expect(rest).toEqual([]);
    expect(key).toMatch(/^[\w.-]+$/);
    expect(Buffer.from(payload, 'base64url').toString()).toBe(JSON.stringify(WEEK_PASS_FIELDS));
    expect(Buffer.from(signature, 'base64url')).toHaveLength(64);
  });

  it('signs the bytes of ODT1.<payload> with ECDSA P-256 and SHA-256', async () => {
    const key = await mintLicenseKey(seller.privateKey, WEEK_PASS);
    const signed = key.slice(0, key.lastIndexOf('.'));
    const signature = Buffer.from(key.slice(key.lastIndexOf('.') + 1), 'base64url');
    const verifier = { key: nodePublicKey(), dsaEncoding: 'ieee-p1363' } as const;

    expect(verify('sha256', Buffer.from(signed), verifier, signature)).toBe(true);
    expect(verify('sha256', Buffer.from(`${signed}.`), verifier, signature)).toBe(false);
  });

  it('accepts a private key with the line break of the file it was read from', async () => {
    const key = await mintLicenseKey(`${seller.privateKey}\n`, WEEK_PASS);
    expect(await verifyLicenseKey(key, seller.publicKey, at(ISSUED))).toEqual(WEEK_PASS);
  });

  it('keeps an id with characters from any script', async () => {
    const license: License = { ...WEEK_PASS, id: 'Zoë-№7-चाबी' };
    const key = await mintLicenseKey(seller.privateKey, license);
    expect(key).toMatch(/^[\w.-]+$/);
    expect(await verifyLicenseKey(key, seller.publicKey, at(ISSUED))).toEqual(license);
  });

  it.each<[string, Record<string, unknown>]>([
    ['an empty id', { id: '' }],
    ['an id that is not text', { id: 12 }],
    ['no products', { products: [] }],
    ['a product that does not exist', { products: ['mail', 'pdf'] }],
    ['products that are not a list', { products: 'all' }],
    ['a plan that does not exist', { plan: 'day' }],
    ['an issue time in milliseconds', { issuedAt: ISSUED * 1000 }],
    ['an issue time with a fraction', { issuedAt: ISSUED + 0.5 }],
    ['an issue time that is not a number', { issuedAt: Number.NaN }],
    ['an expiry in milliseconds', { expiresAt: (ISSUED + 7 * DAY) * 1000 }],
    ['an expiry given as a date', { expiresAt: at(ISSUED + 7 * DAY) }],
    ['an expiry left undefined', { expiresAt: undefined }],
    ['a week plan without an expiry', { expiresAt: null }],
    ['a month plan without an expiry', { plan: 'month', expiresAt: null }],
    ['a year plan without an expiry', { plan: 'year', expiresAt: null }],
    ['a lifetime plan with an expiry', { plan: 'lifetime' }],
  ])('refuses to sign a license with %s', async (_what, changes) => {
    const license = { ...WEEK_PASS, ...changes } as License;
    await expectLicenseError(mintLicenseKey(seller.privateKey, license), 'malformed');
  });

  it.each<[string, () => string]>([
    ['is empty', () => ''],
    ['is not base64', () => '-----BEGIN PRIVATE KEY-----'],
    ['is cut short', () => seller.privateKey.slice(0, 100)],
    ['is the public key', () => seller.publicKey],
  ])('reports a private key that %s as a TypeError', async (_how, privateKey) => {
    await expect(mintLicenseKey(privateKey(), WEEK_PASS)).rejects.toBeInstanceOf(TypeError);
  });
});

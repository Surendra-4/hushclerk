import { createPrivateKey, sign } from 'node:crypto';
import { expect } from 'vitest';
import { LicenseError } from '../src/index';
import type { License, LicenseErrorCode } from '../src/index';

export const DAY = 86_400;

/** 2027-01-15T08:00:00Z. */
export const ISSUED = 1_800_000_000;

export const WEEK_PASS: License = {
  id: 'T3ST-0000-0001',
  products: ['mail'],
  plan: 'week',
  issuedAt: ISSUED,
  expiresAt: ISSUED + 7 * DAY,
};

/** The payload that a key for WEEK_PASS carries. */
export const WEEK_PASS_FIELDS = {
  id: 'T3ST-0000-0001',
  pr: ['mail'],
  pl: 'week',
  ia: ISSUED,
  ex: ISSUED + 7 * DAY,
};

/**
 * Keys minted on 2026-12-23 with a pair whose private half was thrown away. They pin the format:
 * if they stop verifying, so does every key already in a buyer's inbox.
 */
export const SOLD = {
  publicKey:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAErptM46coHTOXRBMiOgA3Y20gdgQY+tpToRqCe1bY3H3OEy2CCb2hZK638eJ311Rw6SOoJGmzpf1nOy3F2+HmOA==',
  lifetimeKey:
    'ODT1.eyJpZCI6IjUyS0stSEJWRC1GMTBTIiwicHIiOlsiYWxsIl0sInBsIjoibGlmZXRpbWUiLCJpYSI6MTc5ODA1Mzg0MywiZXgiOm51bGx9.elqi9dBNbEp9rvD1Z0zCNRpCXwvMJt0f9DQTyfizRip8bQ9TdGy1gCeL4JlZnL5OVNPUE42Nx8L3sSE-sTbfyQ',
  lifetime: {
    id: '52KK-HBVD-F10S',
    products: ['all'],
    plan: 'lifetime',
    issuedAt: 1_798_053_843,
    expiresAt: null,
  },
  weekKey:
    'ODT1.eyJpZCI6Ik1WTTktTkYwMC1WOEY5IiwicHIiOlsibWFpbCIsInhlciJdLCJwbCI6IndlZWsiLCJpYSI6MTc5ODA1Mzg0MywiZXgiOjE3OTg2NTg2NDN9.ItkNreoPQWPCX0HIHAevwZmlyg0qcwB2oe5LTFZoAn4CqJDUhWg5HCuYBRTU_BMmZ9yX3qTZ14a8FoGhcN-HbQ',
  week: {
    id: 'MVM9-NF00-V8F9',
    products: ['mail', 'xer'],
    plan: 'week',
    issuedAt: 1_798_053_843,
    expiresAt: 1_798_658_643,
  },
} as const;

export function at(seconds: number, milliseconds = 0): Date {
  return new Date(seconds * 1000 + milliseconds);
}

/**
 * Builds a key around any payload with Node's own ECDSA rather than the code under test, so the
 * tests can hold keys that `mintLicenseKey` refuses to make, and check the format independently.
 */
export function signWithNode(
  privateKey: string,
  payload: string | Uint8Array,
  prefix = 'ODT1',
): string {
  const unsigned = `${prefix}.${Buffer.from(payload).toString('base64url')}`;
  const der = Buffer.from(privateKey, 'base64');
  const key = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  const signature = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${signature.toString('base64url')}`;
}

export async function expectLicenseError(
  outcome: Promise<unknown>,
  code: LicenseErrorCode,
): Promise<void> {
  const error: unknown = await outcome.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(LicenseError);
  expect(error).toMatchObject({ name: 'LicenseError', code });
}

import type { License } from './api';
import { fromBase64Url, toBase64Url } from './base64';
import { SIGNATURE_LENGTH } from './ecdsa';
import { malformed } from './license-error';
import { decodePayload, encodePayload } from './payload';

/** Names the format and its version: a change to the payload or the signature gets a new prefix. */
const PREFIX = 'ODT1';

/**
 * What a long string picks up between a mail and the clipboard: spaces and line breaks of every
 * kind where it was wrapped (`\s` includes the no-break space), and format characters nobody
 * sees (`\p{Cf}`: zero-width breaks, soft hyphens, direction marks). None of them can occur in a
 * key, so dropping them changes nothing that was signed.
 */
const INVISIBLE = /[\s\p{Cf}]+/gu;

export interface ParsedKey {
  license: License;
  /** The bytes the signature covers: `ODT1.<payload>`. */
  signed: Uint8Array<ArrayBuffer>;
  signature: Uint8Array<ArrayBuffer>;
}

/**
 * The part of a key that gets signed: `ODT1.<payload>`.
 * Throws LicenseError 'malformed' for a license that verification would turn down.
 */
export function unsignedKey(license: License): string {
  return `${PREFIX}.${toBase64Url(new TextEncoder().encode(encodePayload(license)))}`;
}

/** The finished key: `ODT1.<payload>.<signature>`. */
export function signedKey(unsigned: string, signature: Uint8Array): string {
  return `${unsigned}.${toBase64Url(signature)}`;
}

/**
 * Reads a pasted key and checks everything about it except its signature and its expiry.
 * Throws LicenseError 'malformed'.
 */
export function parseLicenseKey(key: string): ParsedKey {
  const [prefix, payload, signature, ...extra] = key.replace(INVISIBLE, '').split('.');
  if (prefix !== PREFIX) throw malformed(`A license key starts with "${PREFIX}."`);
  if (payload === undefined || signature === undefined || extra.length > 0) {
    throw malformed('A license key has three parts separated by dots');
  }

  const payloadBytes = fromBase64Url(payload);
  if (payloadBytes === undefined) throw malformed('The payload is not base64url');
  const signatureBytes = fromBase64Url(signature);
  if (signatureBytes === undefined) throw malformed('The signature is not base64url');
  if (signatureBytes.length !== SIGNATURE_LENGTH) {
    throw malformed(`The signature must be ${SIGNATURE_LENGTH} bytes long`);
  }

  let json: string;
  try {
    json = new TextDecoder('utf-8', { fatal: true }).decode(payloadBytes);
  } catch {
    throw malformed('The payload is not UTF-8 text');
  }
  return {
    license: decodePayload(json),
    signed: new TextEncoder().encode(`${prefix}.${payload}`),
    signature: signatureBytes,
  };
}

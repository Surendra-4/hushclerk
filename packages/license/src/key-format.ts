import type { License } from './api';
import { fromBase64Url, toBase64Url } from './base64';
import { SIGNATURE_LENGTH } from './ecdsa';
import { LicenseError, malformed } from './license-error';
import { decodePayload, encodePayload } from './payload';

/**
 * Names the format and its version. A change to how the payload is written or signed gets a new
 * prefix. A new plan or product does not, because it is only a new name in the same payload: a site
 * built before that name was added turns the key down as 'malformed', like one that is not whole. So
 * put the new site online before you hand out the first key that uses the name.
 */
const PREFIX = 'ODT1';

/**
 * Everything a key is not made of. A long string picks such things up between a mail and the
 * clipboard: spaces and line breaks where it was wrapped, characters nobody sees (zero-width
 * breaks, soft hyphens, direction marks), the ">" of a forwarded mail, the frame a terminal draws.
 * None of them can occur in a key, so dropping them changes nothing that was signed.
 */
const NOT_OF_A_KEY = /[^A-Za-z0-9._-]+/g;

/** How many characters the signature takes in base64url, which is written without padding. */
const SIGNATURE_CHARACTERS = Math.ceil((SIGNATURE_LENGTH * 4) / 3);

/**
 * A key wherever it stands in what was pasted: after "Your key:", inside quotation marks, before
 * the full stop that ends a sentence. The signature has a fixed length, so what follows it is not
 * taken for a part of the key. Sticky, to be tried at each place the prefix is found.
 */
const KEY = new RegExp(`${PREFIX}\\.([A-Za-z0-9_-]+)\\.([A-Za-z0-9_-]{${SIGNATURE_CHARACTERS}})`, 'y');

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

/** Reads the two parts of a key. Throws LicenseError 'malformed' unless both are in order. */
function readParts(payload: string, signature: string): ParsedKey {
  const payloadBytes = fromBase64Url(payload);
  if (payloadBytes === undefined) throw malformed('The payload is not base64url');
  const signatureBytes = fromBase64Url(signature);
  if (signatureBytes === undefined) throw malformed('The signature is not base64url');

  let json: string;
  try {
    json = new TextDecoder('utf-8', { fatal: true }).decode(payloadBytes);
  } catch {
    throw malformed('The payload is not UTF-8 text');
  }
  return {
    license: decodePayload(json),
    signed: new TextEncoder().encode(`${PREFIX}.${payload}`),
    signature: signatureBytes,
  };
}

/**
 * Reads a pasted key and checks everything about it except its signature and its expiry. What
 * was pasted around the key, or got into it on the way, is passed over.
 * Throws LicenseError 'malformed' when no whole key is found.
 */
export function parseLicenseKey(key: string): ParsedKey {
  const text = key.replace(NOT_OF_A_KEY, '');
  const start = `${PREFIX}.`;
  let problem = malformed(`A license key is "${start}", a payload, a dot and a signature of ${SIGNATURE_CHARACTERS} characters`);
  // The words around a key may name the prefix too ("a key starts with ODT1."), so each place counts.
  for (let at = text.indexOf(start); at !== -1; at = text.indexOf(start, at + 1)) {
    KEY.lastIndex = at;
    const found = KEY.exec(text);
    if (found === null) continue;
    try {
      return readParts(found[1] ?? '', found[2] ?? '');
    } catch (error) {
      if (!(error instanceof LicenseError)) throw error;
      problem = error;
    }
  }
  throw problem;
}

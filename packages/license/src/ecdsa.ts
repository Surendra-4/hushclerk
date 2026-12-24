import { fromBase64 } from './base64';

export const KEY_ALGORITHM: EcKeyImportParams = { name: 'ECDSA', namedCurve: 'P-256' };

export const SIGNATURE_ALGORITHM: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' };

/** WebCrypto writes a signature as r and s side by side (IEEE P1363), 32 bytes each, not as DER. */
export const SIGNATURE_LENGTH = 64;

/**
 * Browsers hand out `crypto.subtle` only in secure contexts: https and localhost. On a plain
 * http page it is undefined, and every call would fail with a TypeError that names no cause.
 */
export function subtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) {
    throw new Error(
      'License keys need WebCrypto, which browsers offer only on https and localhost pages',
    );
  }
  return subtle;
}

/**
 * Imports one half of the seller's key pair from base64. Key material that does not import is a
 * fault in the site's or the seller's setup, never in a visitor's license key: hence TypeError.
 */
export async function importEcKey(
  format: 'spki' | 'pkcs8',
  base64: string,
  usage: KeyUsage,
): Promise<CryptoKey> {
  const subtle = subtleCrypto();
  const der = fromBase64(base64);
  const imported = der && subtle.importKey(format, der, KEY_ALGORITHM, false, [usage]);
  const key = await imported?.catch(() => undefined);
  if (key === undefined) throw new TypeError(`Expected a base64 ${format} key on the P-256 curve`);
  return key;
}

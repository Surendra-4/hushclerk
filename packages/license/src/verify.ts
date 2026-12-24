import type { VerifyLicenseKey } from './api';
import { importEcKey, SIGNATURE_ALGORITHM, subtleCrypto } from './ecdsa';
import { isExpired } from './entitles';
import { parseLicenseKey } from './key-format';
import { LicenseError } from './license-error';

/**
 * Checks a pasted license key against the seller's public key (base64 SPKI) and returns what it
 * grants. `now` defaults to this moment.
 *
 * Rejects with LicenseError: 'malformed' when the text is not a complete, well-formed key,
 * 'bad-signature' when it was not issued with the matching private key or was altered since, and
 * 'expired' when it is genuine but its time is up. A `publicKey` that is not a P-256 key is a
 * fault in the site rather than in the visitor's key, and rejects with TypeError.
 */
export const verifyLicenseKey: VerifyLicenseKey = async (key, publicKey, now = new Date()) => {
  // The whole format is checked before the signature, so that a key damaged in copying is
  // reported as damaged. Nothing here is secret, so reading it unverified gives nothing away.
  const { license, signed, signature } = parseLicenseKey(key);
  const verifier = await importEcKey('spki', publicKey, 'verify');
  if (!(await subtleCrypto().verify(SIGNATURE_ALGORITHM, verifier, signature, signed))) {
    throw new LicenseError(
      'bad-signature',
      'The key was not issued by this seller, or has been altered',
    );
  }
  if (isExpired(license, now)) throw new LicenseError('expired', 'The license has expired');
  return license;
};

import type { GenerateKeyPair, MintLicenseKey } from './api';
import { toBase64 } from './base64';
import { importEcKey, KEY_ALGORITHM, SIGNATURE_ALGORITHM, subtleCrypto } from './ecdsa';
import { signedKey, unsignedKey } from './key-format';

/**
 * Creates the seller's key pair. The public key (base64 SPKI) is built into the site; the private
 * key (base64 PKCS#8) signs license keys and must stay with the seller.
 */
export const generateKeyPair: GenerateKeyPair = async () => {
  const subtle = subtleCrypto();
  const pair = await subtle.generateKey(KEY_ALGORITHM, true, ['sign', 'verify']);
  const [publicKey, privateKey] = await Promise.all([
    subtle.exportKey('spki', pair.publicKey),
    subtle.exportKey('pkcs8', pair.privateKey),
  ]);
  return {
    publicKey: toBase64(new Uint8Array(publicKey)),
    privateKey: toBase64(new Uint8Array(privateKey)),
  };
};

/**
 * Signs `license` with the seller's private key and returns the key to send to the buyer:
 * `ODT1.<payload>.<signature>`.
 *
 * Rejects with LicenseError 'malformed' for a license that `verifyLicenseKey` would turn down (an
 * unknown product or plan, timestamps that are not whole seconds, a lifetime plan with an expiry),
 * and with TypeError for a `privateKey` that is not a P-256 key.
 */
export const mintLicenseKey: MintLicenseKey = async (privateKey, license) => {
  const unsigned = unsignedKey(license);
  const signer = await importEcKey('pkcs8', privateKey, 'sign');
  const signed = new TextEncoder().encode(unsigned);
  const signature = await subtleCrypto().sign(SIGNATURE_ALGORITHM, signer, signed);
  return signedKey(unsigned, new Uint8Array(signature));
};

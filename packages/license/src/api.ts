/**
 * Contract for @odt/license: paid unlocks that are checked on the visitor's own machine.
 *
 * A license key is a signed statement of what was bought. The site carries only the public key,
 * so a key can be verified offline and the tools never need to contact a server.
 */

export type ProductId = 'replace' | 'access' | 'mail' | 'xer' | 'payslip';

export type LicensePlan = 'lifetime' | 'year' | 'month' | 'week';

export interface License {
  /** Unique id of this key, for support requests. */
  id: string;
  /** Tools this key unlocks; 'all' unlocks every tool. */
  products: (ProductId | 'all')[];
  plan: LicensePlan;
  /** Seconds since the Unix epoch. */
  issuedAt: number;
  /** Seconds since the Unix epoch; null for a key that never expires. */
  expiresAt: number | null;
}

export type LicenseErrorCode = 'malformed' | 'bad-signature' | 'expired';

/**
 * Checks a key's format, signature (ECDSA P-256 with SHA-256) and expiry.
 * `publicKey` is the base64 SPKI public key. Rejects with LicenseError.
 */
export type VerifyLicenseKey = (key: string, publicKey: string, now?: Date) => Promise<License>;

/** Whether a verified license unlocks a product right now. */
export type Entitles = (license: License | null, product: ProductId, now?: Date) => boolean;

export interface LicenseKeyPair {
  /** Base64 SPKI. Safe to publish; built into the site. */
  publicKey: string;
  /** Base64 PKCS#8. Never leaves the seller's machine. */
  privateKey: string;
}

export type GenerateKeyPair = () => Promise<LicenseKeyPair>;

export type MintLicenseKey = (privateKey: string, license: License) => Promise<string>;

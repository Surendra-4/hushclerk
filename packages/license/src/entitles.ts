import type { Entitles, License } from './api';

/** A key is good through its last second. A clock that cannot be read counts as too late. */
export function isExpired(license: License, now: Date): boolean {
  return license.expiresAt !== null && !(now.getTime() <= license.expiresAt * 1000);
}

/**
 * Whether a license returned by `verifyLicenseKey` unlocks `product` at `now` (default: this
 * moment). No license unlocks nothing; a license for 'all' unlocks every product until it expires.
 */
export const entitles: Entitles = (license, product, now = new Date()) =>
  license !== null &&
  !isExpired(license, now) &&
  license.products.some((unlocked) => unlocked === 'all' || unlocked === product);

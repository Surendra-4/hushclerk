import { AppKitError, createLicenseStore } from '@odt/app-kit';
import type { LicenseState, LicenseStore } from '@odt/app-kit';
import { entitles, LicenseError, verifyLicenseKey } from '@odt/license';
import type { License, LicenseErrorCode, ProductId } from '@odt/license';
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { site } from '../config/site';
import { hasExpired } from './licence-words';

/** Empty until the owner sets a key: there is then nothing to check a licence against. */
const publicKey = site.licensePublicKey;

/** What the page's one store last reported. Every island and every tool reads this same signal. */
const state = signal<LicenseState>({ status: 'none', license: null });

let store: LicenseStore | undefined;

/** The page's one store, created on first use. It reads localStorage, so only the browser may ask. */
function licenceStore(): LicenseStore {
  if (store === undefined) {
    store = createLicenseStore(publicKey);
    store.subscribe((next) => {
      state.value = next;
    });
  }
  return store;
}

export interface StoredLicence {
  /** The licence of the stored key, in date or not. Null without a genuine key. */
  license: License | null;
  /** True when the stored key is genuine and its time is up. */
  expired: boolean;
  /** False when this page cannot check keys: no public key is set, or the browser has no WebCrypto here. */
  available: boolean;
}

/** The stored key as the licence screens show it. Follows every change, in this tab or another. */
export function useStoredLicence(): StoredLicence {
  useEffect(() => {
    if (publicKey !== '') licenceStore();
  }, []);
  const { status, license } = state.value;
  return {
    license,
    // Asked of the clock on every render, so a key that runs out while the page is open stops counting.
    expired: license !== null && hasExpired(license, new Date()),
    available: publicKey !== '' && status !== 'unavailable',
  };
}

export interface LicenceAccess {
  /** Whether the visitor's key unlocks the tool right now. */
  unlocked: boolean;
  /** The visitor's licence while it is in date, whichever tools it is for. */
  license: License | null;
  /** False when this page cannot check keys at all, so nothing can be unlocked on it. */
  available: boolean;
}

/** Whether the visitor's licence key unlocks `product`. Updates when a key is saved or removed. */
export function useLicence(product: ProductId): LicenceAccess {
  const { license, expired, available } = useStoredLicence();
  const inDate = expired ? null : license;
  return { unlocked: entitles(inDate, product), license: inDate, available };
}

export type KeyOutcome =
  | { outcome: 'accepted' }
  /** The key is at fault. `license` is what an expired key was for. */
  | { outcome: 'refused'; reason: LicenseErrorCode; license: License | null }
  /** The page is at fault: it cannot check any key. */
  | { outcome: 'unavailable' };

/** Checks a pasted key and keeps it when it is good. A refused key leaves the stored one in place. */
export async function submitLicenceKey(key: string): Promise<KeyOutcome> {
  try {
    await licenceStore().save(key);
    return { outcome: 'accepted' };
  } catch (error) {
    if (error instanceof AppKitError && error.code === 'license-unavailable') {
      state.value = { status: 'unavailable', license: null, cause: error.cause };
      return { outcome: 'unavailable' };
    }
    if (!(error instanceof LicenseError)) throw error;
    // Seen from 1970 no key has run out yet, so an expired one still says what it was for.
    const license = error.code === 'expired' ? await verifyLicenseKey(key, publicKey, new Date(0)) : null;
    return { outcome: 'refused', reason: error.code, license };
  }
}

/** Forgets the stored key. */
export function removeLicenceKey(): void {
  licenceStore().clear();
}

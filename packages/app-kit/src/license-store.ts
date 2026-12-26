import { LicenseError, verifyLicenseKey } from '@odt/license';
import type { License } from '@odt/license';
import { AppKitError } from './app-kit-error';

const STORAGE_KEY = 'odt.license';

/**
 * What the store knows about the visitor's key. Gate a paid feature with `entitles(license,
 * product)` from @odt/license, which is false for null and for a license that has run out; show
 * the rest from `status`.
 */
export type LicenseState =
  /** No key is stored, or the stored one is not a genuine key of this seller. */
  | { status: 'none'; license: null }
  /**
   * A genuine key, in date ('active') or past its end ('expired'). An expired key keeps its
   * license, so that a screen can say what ran out and when.
   */
  | { status: 'active' | 'expired'; license: License }
  /**
   * Keys cannot be checked on this page: it has no WebCrypto (plain http), or the site's public
   * key is broken. A fault of the site, never of the visitor's key; `cause` is what went wrong.
   */
  | { status: 'unavailable'; license: null; cause: unknown };

type Listener = (state: LicenseState) => void;

export interface LicenseStore {
  /** Checks the stored key and reports what it finds. Never rejects. */
  load(): Promise<LicenseState>;
  /**
   * Verifies the key the visitor pasted and keeps it. When it does not verify, nothing is kept
   * and the key stored before stays: rejects with LicenseError (code 'malformed', 'bad-signature'
   * or 'expired') for a fault in the key, and with AppKitError 'license-unavailable' when this
   * page cannot check keys at all.
   */
  save(key: string): Promise<License>;
  /** Forgets the stored key. */
  clear(): void;
  /**
   * Calls `listener` with the current state once the stored key has been checked, and again
   * whenever the key changes, in this tab or another, and when the page comes back from the
   * browser's memory of pages left. Returns a function that ends the subscription.
   */
  subscribe(listener: Listener): () => void;
}

const NO_LICENSE: LicenseState = { status: 'none', license: null };

/**
 * The visitor's license key, kept in localStorage and checked against `publicKey` (the seller's
 * base64 SPKI key, built into the site) each time it is read. Create one store and share it.
 *
 * Where the browser blocks site data the key cannot be remembered: it then unlocks the tools
 * until the page is closed.
 */
export function createLicenseStore(publicKey: string): LicenseStore {
  const listeners = new Set<Listener>();
  let unsaved: string | null = null;
  // Counts changes of the key, so that a check begun for an earlier key is not delivered.
  let revision = 0;

  const read = (): string | null => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return unsaved;
    }
  };

  const check = async (key: string | null): Promise<LicenseState> => {
    if (key === null) return NO_LICENSE;
    try {
      try {
        return { status: 'active', license: await verifyLicenseKey(key, publicKey) };
      } catch (error) {
        if (!(error instanceof LicenseError) || error.code !== 'expired') throw error;
        // Seen from 1970 no key has run out yet, so a genuine one still yields its license.
        return { status: 'expired', license: await verifyLicenseKey(key, publicKey, new Date(0)) };
      }
    } catch (error) {
      return error instanceof LicenseError ? NO_LICENSE : { status: 'unavailable', license: null, cause: error };
    }
  };

  const checkStored = async (deliver: Listener): Promise<void> => {
    const started = revision;
    const state = await check(read());
    if (started === revision) deliver(state);
  };

  const publish = (state: LicenseState): void => {
    for (const listener of listeners) listener(state);
  };

  const replace = (key: string | null, state: LicenseState): void => {
    unsaved = key;
    try {
      if (key === null) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, key);
    } catch {
      // Site data is blocked: `unsaved` carries the key for as long as the page lives.
    }
    revision++;
    publish(state);
  };

  // Fires only for changes made in other tabs; a null key means the whole storage was emptied.
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    revision++;
    void checkStored(publish);
  };

  // A page that Back brings out of the browser's memory has heard none of what other pages stored meanwhile.
  const onPageShow = (event: PageTransitionEvent): void => {
    if (!event.persisted) return;
    revision++;
    void checkStored(publish);
  };

  return {
    load: () => check(read()),

    async save(key) {
      let license: License;
      try {
        license = await verifyLicenseKey(key, publicKey);
      } catch (error) {
        if (error instanceof LicenseError) throw error;
        throw new AppKitError('license-unavailable', 'License keys cannot be checked on this page', {
          cause: error,
        });
      }
      replace(key, { status: 'active', license });
      return license;
    },

    clear() {
      replace(null, NO_LICENSE);
    },

    subscribe(listener) {
      if (listeners.size === 0) {
        addEventListener('storage', onStorage);
        addEventListener('pageshow', onPageShow);
      }
      listeners.add(listener);
      void checkStored((state) => {
        if (listeners.has(listener)) listener(state);
      });
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          removeEventListener('storage', onStorage);
          removeEventListener('pageshow', onPageShow);
        }
      };
    },
  };
}

import { entitles, LicenseError, verifyLicenseKey } from '@odt/license';
import type { License, LicenseKeyPair } from '@odt/license';
import { generateKeyPair, mintLicenseKey } from '@odt/license/mint';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppKitError, createLicenseStore } from '../src/index';
import type { LicenseState } from '../src/index';

const NOW = Math.floor(Date.now() / 1000);

const LICENSE: License = {
  id: 'TEST-0001',
  products: ['mail'],
  plan: 'year',
  issuedAt: NOW - 60,
  expiresAt: NOW + 3600,
};

const NONE: LicenseState = { status: 'none', license: null };
const ACTIVE: LicenseState = { status: 'active', license: LICENSE };
const EXPIRED: LicenseState = { status: 'expired', license: LICENSE };

let seller: LicenseKeyPair;
let stranger: LicenseKeyPair;
let key: string;

beforeAll(async () => {
  [seller, stranger] = await Promise.all([generateKeyPair(), generateKeyPair()]);
  key = await mintLicenseKey(seller.privateKey, LICENSE);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});

/** Moves the clock to a second after LICENSE has run out. */
function letLicenseRunOut(): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime((NOW + 3601) * 1000);
}

describe('license store', () => {
  it('has no license until a key is saved', async () => {
    await expect(createLicenseStore(seller.publicKey).load()).resolves.toEqual(NONE);
  });

  it('keeps a pasted key for the next page load', async () => {
    const store = createLicenseStore(seller.publicKey);

    await expect(store.save(`  ${key}\n`)).resolves.toEqual(LICENSE);

    await expect(store.load()).resolves.toEqual(ACTIVE);
    await expect(createLicenseStore(seller.publicKey).load()).resolves.toEqual(ACTIVE);
  });

  it('forgets the key when cleared', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);

    store.clear();

    await expect(store.load()).resolves.toEqual(NONE);
    await expect(createLicenseStore(seller.publicKey).load()).resolves.toEqual(NONE);
  });

  it('turns down a pasted key that does not verify and keeps what was stored before', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);
    const forged = await mintLicenseKey(stranger.privateKey, { ...LICENSE, products: ['all'] });
    const lapsed = await mintLicenseKey(seller.privateKey, { ...LICENSE, id: 'TEST-0002', expiresAt: NOW - 1 });

    await expect(store.save(forged)).rejects.toMatchObject({ name: 'LicenseError', code: 'bad-signature' });
    await expect(store.save('not a key')).rejects.toMatchObject({ name: 'LicenseError', code: 'malformed' });
    await expect(store.save(lapsed)).rejects.toMatchObject({ name: 'LicenseError', code: 'expired' });

    await expect(store.load()).resolves.toEqual(ACTIVE);
  });

  it('treats a stored key that no longer verifies as no license', async () => {
    await createLicenseStore(seller.publicKey).save(key);

    await expect(createLicenseStore(stranger.publicKey).load()).resolves.toEqual(NONE);
  });

  it('still hands back the license of a stored key that has run out, marked expired', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);

    letLicenseRunOut();
    const state = await store.load();

    expect(state).toEqual(EXPIRED);
    expect(entitles(state.license, 'mail')).toBe(false);
  });

  it('tells a subscriber the current state, then every change until it unsubscribes', async () => {
    const store = createLicenseStore(seller.publicKey);
    const seen: LicenseState[] = [];

    const unsubscribe = store.subscribe((state) => seen.push(state));
    await expect.poll(() => seen).toEqual([NONE]);

    await store.save(key);
    expect(seen).toEqual([NONE, ACTIVE]);

    store.clear();
    expect(seen).toEqual([NONE, ACTIVE, NONE]);

    unsubscribe();
    await store.save(key);
    expect(seen).toHaveLength(3);
  });

  it('starts a later subscriber with the license already stored', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);
    const seen: LicenseState[] = [];

    store.subscribe((state) => seen.push(state));

    await expect.poll(() => seen).toEqual([ACTIVE]);
  });

  it('starts a subscriber with an expired license when the stored key has run out', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);
    letLicenseRunOut();
    const seen: LicenseState[] = [];

    store.subscribe((state) => seen.push(state));

    await expect.poll(() => seen).toEqual([EXPIRED]);
  });

  it('does not report a key that was cleared while it was still being checked', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);
    const seen: LicenseState[] = [];

    store.subscribe((state) => seen.push(state));
    store.clear();
    // Long enough for the check that began when subscribing to have finished.
    await verifyLicenseKey(key, seller.publicKey);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(seen).toEqual([NONE]);
  });

  it('tells subscribers when another tab saves or clears the key', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);
    const stored = Object.entries(localStorage);
    store.clear();
    const seen: LicenseState[] = [];
    store.subscribe((state) => seen.push(state));
    await expect.poll(() => seen).toEqual([NONE]);

    // A blank frame shares this page's storage, and to the browser its writes come from another document.
    const frame = document.body.appendChild(document.createElement('iframe'));
    const otherTab = frame.contentWindow?.localStorage;
    for (const [name, value] of stored) otherTab?.setItem(name, value);
    await expect.poll(() => seen).toEqual([NONE, ACTIVE]);

    otherTab?.clear();
    await expect.poll(() => seen).toEqual([NONE, ACTIVE, NONE]);
    frame.remove();
  });

  it('looks again when Back brings the page out of the browser\'s memory, where no news of other pages reaches it', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);
    const stored = Object.entries(localStorage);
    store.clear();
    const seen: LicenseState[] = [];
    const stop = store.subscribe((state) => seen.push(state));
    await expect.poll(() => seen).toEqual([NONE]);

    // The key was entered on a page opened from this one. A page's own writes tell it nothing, as none did then.
    for (const [name, value] of stored) localStorage.setItem(name, value);
    const read = vi.spyOn(Storage.prototype, 'getItem');
    // The first showing of a page is of what it has just read.
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    expect(read).not.toHaveBeenCalled();
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await expect.poll(() => seen).toEqual([NONE, ACTIVE]);

    // The stores of the tests before this one still listen, and each has looked once. This one stops.
    const looked = read.mock.calls.length;
    stop();
    read.mockClear();
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(read).toHaveBeenCalledTimes(looked - 1);
  });

  it('unlocks the tools until the page closes when the browser blocks site data', async () => {
    const blocked = (): never => {
      throw new DOMException('Access is denied for this document.', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
    const store = createLicenseStore(seller.publicKey);

    await expect(store.load()).resolves.toEqual(NONE);
    await expect(store.save(key)).resolves.toEqual(LICENSE);
    await expect(store.load()).resolves.toEqual(ACTIVE);

    store.clear();
    await expect(store.load()).resolves.toEqual(NONE);
  });
});

describe('license store on a page that cannot check keys', () => {
  /** What a store reports, and how it turns a pasted key down, when checking fails with `fault`. */
  async function expectUnavailable(store: ReturnType<typeof createLicenseStore>, fault: unknown): Promise<void> {
    const unavailable = { status: 'unavailable', license: null, cause: fault };
    await expect(store.load()).resolves.toEqual(unavailable);

    const seen: LicenseState[] = [];
    store.subscribe((state) => seen.push(state));
    await expect.poll(() => seen).toEqual([unavailable]);

    const refusal: unknown = await store.save(key).catch((reason: unknown) => reason);
    expect(refusal).toBeInstanceOf(AppKitError);
    expect(refusal).not.toBeInstanceOf(LicenseError);
    expect(refusal).toMatchObject({ code: 'license-unavailable', cause: fault });
  }

  it('reports a broken public key in the site as unavailable, not as a bad key', async () => {
    await createLicenseStore(seller.publicKey).save(key);

    await expectUnavailable(createLicenseStore(btoa('not a public key')), expect.any(TypeError));

    await expect(createLicenseStore(seller.publicKey).load()).resolves.toEqual(ACTIVE);
  });

  it('reports a page without WebCrypto as unavailable, not as a bad key', async () => {
    const store = createLicenseStore(seller.publicKey);
    await store.save(key);
    // What a plain http page looks like: the browser withholds crypto.subtle.
    vi.stubGlobal('crypto', {});

    await expectUnavailable(store, expect.objectContaining({ message: expect.stringContaining('WebCrypto') }));
  });
});

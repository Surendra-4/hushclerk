import { generateKeyPairSync } from 'node:crypto';
import { generateKeyPair } from '@odt/license/mint';
import { describe, expect, it } from 'vitest';
import { currencies, offers as sold, refunds as written } from '../content/pricing';
import type { Currency, Offer, Price } from '../content/types';
import { checkoutUrl, testRefundsSetting } from './checkout';
import { checkCheckout } from './checkout-check';

const price = (currency: Currency, provisional: boolean): Price => ({ amount: 1, currency, provisional });

/** Two plans with every price confirmed, except the year in rupees. */
const offers: Pick<Offer, 'plan' | 'name' | 'prices'>[] = [
  { plan: 'week', name: '7-day pass', prices: { USD: price('USD', false), INR: price('INR', false) } },
  { plan: 'year', name: 'One-year plan', prices: { USD: price('USD', false), INR: price('INR', true) } },
];

const { publicKey, privateKey } = await generateKeyPair();
const key = { PUBLIC_LICENSE_PUBLIC_KEY: publicKey };
const statement = ['Money back within 14 days, asked for by email.'];
const check =
  (settings: Record<string, unknown>, refunds: readonly string[] = statement) =>
  (): void =>
    checkCheckout(settings, offers, refunds);

describe('checkCheckout', () => {
  it('lets a site build that sells nothing, with a public key or without', () => {
    expect(check({})).not.toThrow();
    expect(check(key)).not.toThrow();
    expect(check({ PUBLIC_CHECKOUT_WEEK_USD: '', PUBLIC_CHECKOUT_YEAR_INR: '' })).not.toThrow();
  });

  it.each(['https://checkout.example/week', 'https://checkout.example', 'HTTPS://pay.example/b?plan=week&c=usd#now'])(
    'takes %s',
    (address) => {
      expect(check({ ...key, PUBLIC_CHECKOUT_WEEK_USD: address })).not.toThrow();
    },
  );

  it.each([
    'checkout.example/week',
    ' ',
    'javascript:alert(1)',
    'http://checkout.example/week',
    '//pay.example/y',
    '/week',
    'https:checkout.example/week',
    'https://',
    'https:///week',
    ' https://checkout.example/week',
    'https://checkout.example/a week',
    'https://user:secret@pay.example/week',
    'https://pay.example@other.example/week',
    'https://\\other.example/week',
    'https://./week',
  ])('turns down %j and names the setting', (address) => {
    expect(check({ ...key, PUBLIC_CHECKOUT_WEEK_INR: address })).toThrow(
      `PUBLIC_CHECKOUT_WEEK_INR is ${JSON.stringify(address)}. It has to be a whole address that starts with https://`,
    );
  });

  it('turns down an address with a character that nobody can see, and shows it', () => {
    expect(check({ ...key, PUBLIC_CHECKOUT_WEEK_INR: 'https://pay.example/week\u200b' })).toThrow(
      String.raw`PUBLIC_CHECKOUT_WEEK_INR is "https://pay.example/week\u200b". It has to be a whole address`,
    );
  });

  it.each(['PUBLIC_CHECKOUT_WEEK_INR', 'PUBLIC_CHECKOUT_YEAR_USD'])('takes no address for the week that %s has too', (setting) => {
    const address = 'https://checkout.example/week';
    expect(check({ ...key, PUBLIC_CHECKOUT_WEEK_USD: address, [setting]: address })).toThrow(
      `PUBLIC_CHECKOUT_WEEK_USD and ${setting} hold the same address`,
    );
    expect(check({ ...key, PUBLIC_CHECKOUT_WEEK_USD: address, [setting]: `${address}-2` })).not.toThrow();
  });

  it.each([undefined, ''])('sells nothing while the public key is %j', (unset) => {
    const settings = { PUBLIC_CHECKOUT_WEEK_USD: 'https://checkout.example/week', PUBLIC_LICENSE_PUBLIC_KEY: unset };
    expect(check(settings)).toThrow('PUBLIC_LICENSE_PUBLIC_KEY is not set');
  });

  it.each([
    ['a word', 'not-a-key'],
    ['a space', ' '],
    ['a part of a key', publicKey.slice(0, 40)],
    ['a key with more after it', Buffer.from(`${atob(publicKey)}!`, 'latin1').toString('base64')],
    ['a key on another curve', generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64')],
  ])('turns down %s for a public key, with nothing on sale too', (_what, value) => {
    expect(check({ PUBLIC_LICENSE_PUBLIC_KEY: value })).toThrow('PUBLIC_LICENSE_PUBLIC_KEY is not a public key');
  });

  it.each([
    ['as keygen writes it', `${privateKey}\n`],
    ['as a PEM file', `-----BEGIN PRIVATE KEY-----\n${privateKey}\n-----END PRIVATE KEY-----`],
  ])('never publishes a private key %s, and does not repeat it', (_what, value) => {
    const build = check({ PUBLIC_LICENSE_PUBLIC_KEY: value });
    expect(build).toThrow('PUBLIC_LICENSE_PUBLIC_KEY holds a private key');
    expect(build).not.toThrow(privateKey);
  });

  it('sells at a confirmed price only, in each currency by itself', () => {
    const address = 'https://checkout.example/year';
    expect(check({ ...key, PUBLIC_CHECKOUT_YEAR_USD: address })).not.toThrow();
    expect(check({ ...key, PUBLIC_CHECKOUT_YEAR_INR: address })).toThrow(
      'PUBLIC_CHECKOUT_YEAR_INR puts the one-year plan on sale at a price that is still provisional. Confirm the price first',
    );
  });

  it('sells at a provisional price only where the build says so', () => {
    const settings = { ...key, PUBLIC_CHECKOUT_YEAR_INR: 'https://checkout.example/year' };
    expect(check({ ...settings, ALLOW_PROVISIONAL_PRICES_ON_SALE: '1' })).not.toThrow();
    expect(check({ ...settings, ALLOW_PROVISIONAL_PRICES_ON_SALE: '0' })).toThrow('still provisional');
  });

  it.each([[[]], [['']], [['  ', '']]])('sells nothing while the refund statement is %j', (unwritten) => {
    const settings = { ...key, PUBLIC_CHECKOUT_WEEK_USD: 'https://pay.hushclerk.test/week' };
    expect(check(settings, unwritten)).toThrow(
      'There is a checkout address and no refund statement, which the terms have to print. Write it in "refunds" in site/src/content/pricing.ts.',
    );
    expect(check(settings)).not.toThrow();
  });

  it('asks for no refund statement while nothing is sold', () => {
    expect(check({}, [])).not.toThrow();
    expect(check({ ...key, PUBLIC_CHECKOUT_WEEK_USD: '' }, [])).not.toThrow();
  });

  it('takes the stand-in of the browser tests beside addresses that lead nowhere, and beside no other', () => {
    const tests = { ...key, [testRefundsSetting]: 'TEST ONLY', PUBLIC_CHECKOUT_WEEK_USD: 'https://checkout.example/week' };
    expect(check(tests, [])).not.toThrow();
    const real = check({ ...tests, PUBLIC_CHECKOUT_YEAR_USD: 'https://pay.hushclerk.test/year' }, []);
    expect(real).toThrow(`${testRefundsSetting} is for the browser tests`);
    expect(real).toThrow('no refund statement');
    // Nor beside a written statement, which is the one the terms would print.
    expect(check({ ...tests, PUBLIC_CHECKOUT_YEAR_USD: 'https://pay.hushclerk.test/year' })).toThrow('is for the browser tests');
    // A name that only begins like an example's is somebody's own.
    expect(check({ ...tests, PUBLIC_CHECKOUT_WEEK_USD: 'https://checkout.example.com/week' }, [])).toThrow('is for the browser tests');
  });

  it('takes no stand-in in what Vercel builds, whatever is or is not on sale', () => {
    const example = { ...key, PUBLIC_CHECKOUT_WEEK_USD: 'https://checkout.example/week' };
    for (const settings of [{}, example]) {
      expect(check({ ...settings, [testRefundsSetting]: 'TEST ONLY', VERCEL: '1' })).toThrow(
        `${testRefundsSetting} is for the browser tests: it is refused on Vercel`,
      );
    }
    // Vercel's own builds are otherwise built as any are.
    expect(check({ ...example, VERCEL: '1' })).not.toThrow();
    expect(check({ VERCEL: '1' }, [])).not.toThrow();
  });

  it('names every fault at once', () => {
    const settings = { PUBLIC_CHECKOUT_WEEK_USD: 'checkout.example', PUBLIC_CHECKOUT_YEAR_INR: 'http://checkout.example' };
    expect(check(settings)).toThrow(
      /WEEK_USD is .*\n- PUBLIC_CHECKOUT_YEAR_INR is .*\n- PUBLIC_CHECKOUT_YEAR_INR puts .*\n- PUBLIC_LICENSE_PUBLIC_KEY is not set/,
    );
  });
});

describe('the refund statement', () => {
  // Whatever settings this run was given: a build with them would stop for the same reason.
  it('is written wherever there is a checkout address', () => {
    const selling = sold.some(({ plan }) => currencies.some((currency) => checkoutUrl(plan, currency) !== undefined));
    expect(
      selling && written.every((paragraph) => paragraph.trim() === ''),
      'There is a checkout address and no refund statement: write it in "refunds", in src/content/pricing.ts.',
    ).toBe(false);
  });
});

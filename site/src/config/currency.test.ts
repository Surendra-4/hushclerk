import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { currencyScript } from './currency';

/**
 * The currency the head script marks a page with. It runs as text among nothing but what is given
 * here, as it does in a page, so a script that leaned on its module would fail these tests.
 */
function markedCurrency(timeZone: string, getItem: (key: string) => string | null = () => null): string | undefined {
  const dataset: { currency?: string } = {};
  runInNewContext(currencyScript(), {
    Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone }) }) },
    localStorage: { getItem },
    document: { documentElement: { dataset } },
  });
  return dataset.currency;
}

describe('the currency of a page', () => {
  it.each(['Asia/Kolkata', 'Asia/Calcutta'])('is rupees on a device set to %s', (timeZone) => {
    expect(markedCurrency(timeZone)).toBe('INR');
  });

  it.each(['Europe/London', 'America/New_York', 'Asia/Colombo', 'Asia/Dubai', 'UTC'])(
    'is US dollars on a device set to %s',
    (timeZone) => {
      expect(markedCurrency(timeZone)).toBe('USD');
    },
  );

  it('is the one the visitor chose, wherever the device says it is', () => {
    const chose = (currency: string) => (key: string) => (key === 'odt.currency' ? currency : null);
    expect(markedCurrency('Asia/Kolkata', chose('USD'))).toBe('USD');
    expect(markedCurrency('Europe/London', chose('INR'))).toBe('INR');
  });

  it('goes by the time zone when what is stored is not a currency on sale', () => {
    expect(markedCurrency('Asia/Kolkata', () => 'EUR')).toBe('INR');
    expect(markedCurrency('Europe/London', () => '')).toBe('USD');
  });

  it('goes by the time zone when the browser keeps no site data', () => {
    const blocked = (): never => {
      throw new Error('The operation is insecure.');
    };
    expect(markedCurrency('Asia/Calcutta', blocked)).toBe('INR');
    expect(markedCurrency('America/New_York', blocked)).toBe('USD');
  });
});

describe('the currency of a page in a browser that was told a country before', () => {
  const kept = (entries: Record<string, string>) => (key: string) => entries[key] ?? null;

  it('is rupees in India and US dollars in every other country, whatever the device is set to', () => {
    expect(markedCurrency('Europe/London', kept({ 'odt.country': 'IN' }))).toBe('INR');
    expect(markedCurrency('Asia/Kolkata', kept({ 'odt.country': 'US' }))).toBe('USD');
    expect(markedCurrency('Asia/Kolkata', kept({ 'odt.country': 'LK' }))).toBe('USD');
  });

  it.each(['in', 'I', 'INDIA', 'IN ', '', '<script>'])('goes by the time zone when what is stored is "%s"', (country) => {
    expect(markedCurrency('Asia/Kolkata', kept({ 'odt.country': country }))).toBe('INR');
    expect(markedCurrency('Europe/London', kept({ 'odt.country': country }))).toBe('USD');
  });

  it('is still the one the visitor chose', () => {
    expect(markedCurrency('Asia/Kolkata', kept({ 'odt.country': 'IN', 'odt.currency': 'USD' }))).toBe('USD');
    expect(markedCurrency('Europe/London', kept({ 'odt.country': 'US', 'odt.currency': 'INR' }))).toBe('INR');
  });
});

describe('asking the host for the country', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const naming = (country: string) => () => Promise.resolve(new Response(null, { headers: { 'X-Country': country } }));

  /**
   * A page that has been marked, on a device set to `timeZone`, and whose host answers with `answer`.
   * `shown` lists the currencies it has been in, one after the other. Like every page it has the module
   * to itself, and so what the module remembers.
   */
  async function openPage(
    timeZone: string,
    answer: () => Promise<Response>,
    stored: Record<string, string> | 'blocked' = {},
  ) {
    const shown: (string | undefined)[] = [];
    const dataset = {
      get currency() {
        return shown.at(-1);
      },
      set currency(currency) {
        if (currency !== shown.at(-1)) shown.push(currency);
      },
    };
    const refuse = (): never => {
      throw new Error('The operation is insecure.');
    };
    const storage =
      stored === 'blocked'
        ? { getItem: refuse, setItem: refuse }
        : {
            getItem: (key: string) => stored[key] ?? null,
            setItem: (key: string, value: string) => {
              stored[key] = value;
            },
          };
    const ask = vi.fn(answer);
    vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({ resolvedOptions: () => ({ timeZone }) } as Intl.DateTimeFormat);
    vi.stubGlobal('document', { documentElement: { dataset } });
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', ask);
    vi.resetModules();
    const page = await import('./currency');
    page.refreshCurrency();
    return { ...page, dataset, shown, stored, ask };
  }

  /** An answer that waits until it is `given`. */
  function late(country: string) {
    let give = (): void => {};
    const given = new Promise<void>((resolve) => {
      give = resolve;
    });
    return { answer: () => given.then(naming(country)), give };
  }

  it('asks once, for the headers alone, and past every cache', async () => {
    const { learnCountry, ask } = await openPage('Asia/Kolkata', naming('IN'));
    await learnCountry();
    expect(ask.mock.calls).toEqual([['/country.txt', { method: 'HEAD', cache: 'no-store' }]]);
  });

  it.each([
    ['Asia/Kolkata', 'INR', 'US', 'USD'],
    ['Europe/London', 'USD', 'IN', 'INR'],
  ])('on a device set to %s turns the page from %s, once the host says %s, to %s', async (timeZone, first, country, then) => {
    const { learnCountry, dataset, stored } = await openPage(timeZone, naming(country));
    expect(dataset.currency).toBe(first);
    await learnCountry();
    expect(dataset.currency).toBe(then);
    expect(stored).toEqual({ 'odt.country': country });
  });

  it('goes by the new country when the visitor has moved since', async () => {
    const { learnCountry, dataset, stored } = await openPage('Asia/Kolkata', naming('US'), { 'odt.country': 'IN' });
    await learnCountry();
    expect(dataset.currency).toBe('USD');
    expect(stored).toEqual({ 'odt.country': 'US' });
  });

  it.each([
    ['names no country', () => Promise.resolve(new Response(null))],
    ...['in', 'I', 'INDIA', '', '<script>'].map((country) => [`says "${country}"`, naming(country)] as const),
    ['cannot be reached', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const)('changes nothing when the host %s', async (_what, answer) => {
    const fresh = await openPage('Asia/Kolkata', answer);
    await fresh.learnCountry();
    expect(fresh.dataset.currency).toBe('INR');
    expect(fresh.stored).toEqual({});

    const told = await openPage('Asia/Kolkata', answer, { 'odt.country': 'US' });
    await told.learnCountry();
    expect(told.dataset.currency).toBe('USD');
    expect(told.stored).toEqual({ 'odt.country': 'US' });
  });

  it('leaves the page in the currency the visitor chose before, and still keeps the country', async () => {
    const { learnCountry, dataset, stored } = await openPage('Asia/Kolkata', naming('US'), { 'odt.currency': 'INR' });
    await learnCountry();
    expect(dataset.currency).toBe('INR');
    expect(stored).toEqual({ 'odt.currency': 'INR', 'odt.country': 'US' });
  });

  it.each([
    ['one press', 1, 'IN', 'USD'],
    ['two presses', 2, 'US', 'INR'],
  ])('leaves the choice made by %s of the switch while the answer was on its way', async (_what, presses, country, choice) => {
    for (const storage of [{}, 'blocked'] as const) {
      const { answer, give } = late(country);
      const { learnCountry, switchCurrency, dataset } = await openPage('Asia/Kolkata', answer, storage);
      const learnt = learnCountry();
      for (let press = 0; press < presses; press++) switchCurrency();
      give();
      await learnt;
      expect(dataset.currency).toBe(choice);
    }
  });

  it('turns the page once and no more in a browser that keeps no site data, also when it is shown again', async () => {
    const { learnCountry, refreshCurrency, shown } = await openPage('Asia/Kolkata', naming('US'), 'blocked');
    await learnCountry();
    refreshCurrency();
    refreshCurrency();
    expect(shown).toEqual(['INR', 'USD']);
  });

  it('keeps to a choice made on the page when it is shown again, in a browser that keeps no site data', async () => {
    const { learnCountry, switchCurrency, refreshCurrency, shown } = await openPage('Asia/Kolkata', naming('IN'), 'blocked');
    await learnCountry();
    switchCurrency();
    refreshCurrency();
    expect(shown).toEqual(['INR', 'USD']);
  });

  it('goes by what the page knows after another page has emptied the storage', async () => {
    const stored: Record<string, string> = {};
    const empty = (): void => {
      for (const key of Object.keys(stored)) delete stored[key];
    };
    const { learnCountry, switchCurrency, refreshCurrency, dataset } = await openPage('Asia/Kolkata', naming('US'), stored);
    await learnCountry();
    empty();
    refreshCurrency();
    expect(dataset.currency).toBe('USD');

    switchCurrency();
    empty();
    refreshCurrency();
    expect(dataset.currency).toBe('INR');
  });

  it('puts a choice made since on another page before the one made on this page', async () => {
    const stored: Record<string, string> = {};
    const { switchCurrency, refreshCurrency, dataset } = await openPage('Asia/Kolkata', naming('IN'), stored);
    switchCurrency();
    expect(dataset.currency).toBe('USD');
    stored['odt.currency'] = 'INR';
    refreshCurrency();
    expect(dataset.currency).toBe('INR');
  });
});

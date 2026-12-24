import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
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

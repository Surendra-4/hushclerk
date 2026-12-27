import { afterEach, describe, expect, it, vi } from 'vitest';
import { asksNotToBeCounted, keepChoice, keptChoice, mayBeCounted, NOT_COUNTED_KEY } from './not-counted';

/** A browser's local storage, holding what is given, or one that keeps no site data. */
function browserKeeps(held: Record<string, string> | 'nothing'): Record<string, string> {
  const items: Record<string, string> = held === 'nothing' ? {} : { ...held };
  const refuse = (): never => {
    throw new Error('The operation is insecure.');
  };
  vi.stubGlobal(
    'localStorage',
    held === 'nothing'
      ? { getItem: refuse, setItem: refuse, removeItem: refuse }
      : {
          getItem: (key: string) => items[key] ?? null,
          setItem: (key: string, value: string) => void (items[key] = value),
          removeItem: (key: string) => void delete items[key],
        },
  );
  return items;
}

afterEach(() => vi.unstubAllGlobals());

describe('whether a page view may be counted', () => {
  it('may be where neither the browser nor the visitor has said no', () => {
    browserKeeps({});
    expect(mayBeCounted({})).toBe(true);
    expect(mayBeCounted({ doNotTrack: null, globalPrivacyControl: false })).toBe(true);
    // "unspecified" and "0" are not a request.
    expect(mayBeCounted({ doNotTrack: 'unspecified' })).toBe(true);
    expect(mayBeCounted({ doNotTrack: '0' })).toBe(true);
  });

  it('may not where the visitor has switched counting off', () => {
    browserKeeps({ [NOT_COUNTED_KEY]: '1' });
    expect(mayBeCounted({})).toBe(false);
  });

  it.each([
    ['Global Privacy Control', { globalPrivacyControl: true }],
    ['Do Not Track', { doNotTrack: '1' }],
  ])('may not where the browser sends %s, whatever the visitor chose here', (_signal, browser) => {
    browserKeeps({});
    expect(asksNotToBeCounted(browser)).toBe(true);
    expect(mayBeCounted(browser)).toBe(false);
  });

  it('may be where the browser keeps no site data, and so no choice, unless it asks itself', () => {
    browserKeeps('nothing');
    expect(keptChoice()).toBeUndefined();
    expect(mayBeCounted({})).toBe(true);
    expect(mayBeCounted({ globalPrivacyControl: true })).toBe(false);
  });
});

describe('the choice', () => {
  it('is kept under its one name, and taken back', () => {
    const items = browserKeeps({});
    expect(keptChoice()).toBe(false);
    expect(keepChoice(true)).toBe(true);
    expect(Object.keys(items)).toEqual([NOT_COUNTED_KEY]);
    expect(keptChoice()).toBe(true);
    expect(keepChoice(false)).toBe(true);
    expect(Object.keys(items)).toEqual([]);
  });

  it('is not made where the browser would not keep it', () => {
    browserKeeps('nothing');
    expect(keepChoice(true)).toBe(false);
  });
});

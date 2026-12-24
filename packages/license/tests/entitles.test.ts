import { describe, expect, it } from 'vitest';
import { entitles } from '../src/index';
import type { License, ProductId } from '../src/index';
import { at, DAY, ISSUED, WEEK_PASS } from './helpers';

const EVERY_PRODUCT: ProductId[] = ['replace', 'access', 'mail', 'xer', 'payslip'];

const LIFETIME_ALL: License = {
  id: 'T3ST-0000-0002',
  products: ['all'],
  plan: 'lifetime',
  issuedAt: ISSUED,
  expiresAt: null,
};

const WEEK_ALL: License = { ...WEEK_PASS, products: ['all'] };

function unlockedBy(license: License | null, now: Date): ProductId[] {
  return EVERY_PRODUCT.filter((product) => entitles(license, product, now));
}

describe('entitles', () => {
  it('unlocks nothing without a license', () => {
    expect(unlockedBy(null, at(ISSUED))).toEqual([]);
  });

  it('unlocks the products a license names and no others', () => {
    const two: License = { ...WEEK_PASS, products: ['xer', 'replace'] };

    expect(unlockedBy(WEEK_PASS, at(ISSUED))).toEqual(['mail']);
    expect(unlockedBy(two, at(ISSUED))).toEqual(['replace', 'xer']);
  });

  it('unlocks every product for a license to all of them', () => {
    const allAndOne: License = { ...WEEK_PASS, products: ['mail', 'all'] };

    expect(unlockedBy(LIFETIME_ALL, at(ISSUED))).toEqual(EVERY_PRODUCT);
    expect(unlockedBy(WEEK_ALL, at(ISSUED))).toEqual(EVERY_PRODUCT);
    expect(unlockedBy(allAndOne, at(ISSUED))).toEqual(EVERY_PRODUCT);
  });

  it('unlocks through the last second of a license and not a millisecond longer', () => {
    const lastSecond = ISSUED + 7 * DAY;

    expect(entitles(WEEK_PASS, 'mail', at(lastSecond, -1))).toBe(true);
    expect(entitles(WEEK_PASS, 'mail', at(lastSecond))).toBe(true);
    expect(entitles(WEEK_PASS, 'mail', at(lastSecond, 1))).toBe(false);
    expect(unlockedBy(WEEK_ALL, at(lastSecond))).toEqual(EVERY_PRODUCT);
    expect(unlockedBy(WEEK_ALL, at(lastSecond, 1))).toEqual([]);
  });

  it('never stops unlocking for a license without an expiry', () => {
    expect(unlockedBy(LIFETIME_ALL, new Date('9999-12-31T23:59:59Z'))).toEqual(EVERY_PRODUCT);
  });

  it('goes by the current time unless another is given', () => {
    const now = Math.floor(Date.now() / 1000);

    expect(entitles({ ...WEEK_PASS, expiresAt: now + DAY }, 'mail')).toBe(true);
    expect(entitles({ ...WEEK_PASS, expiresAt: now - DAY }, 'mail')).toBe(false);
    expect(entitles(LIFETIME_ALL, 'payslip')).toBe(true);
    expect(entitles(null, 'payslip')).toBe(false);
  });

  it('unlocks nothing with an expiry when the time cannot be told', () => {
    expect(unlockedBy(WEEK_ALL, new Date(Number.NaN))).toEqual([]);
  });
});

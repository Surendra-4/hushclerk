import type { License } from '@odt/license';
import { describe, expect, it } from 'vitest';
import { offers } from '../content/pricing';
import { hasExpired, licenceSentence, otherToolSentence, refusalSentence } from './licence-words';

/** Seconds since the epoch for a moment given as the local clock shows it, so the tests read the same in any time zone. */
const local = (year: number, month: number, day: number, hour: number, minute: number): number =>
  new Date(year, month - 1, day, hour, minute).getTime() / 1000;

const issued = local(2026, 12, 24, 14, 30);
const expires = local(2026, 12, 31, 14, 30);

const lifetime: License = { id: 'A', products: ['replace'], plan: 'lifetime', issuedAt: issued, expiresAt: null };
const weekPass: License = { id: 'B', products: ['replace'], plan: 'week', issuedAt: issued, expiresAt: expires };

const during = new Date(2026, 11, 28);
const after = new Date(2027, 0, 2);

describe('hasExpired', () => {
  it('never ends a lifetime licence', () => {
    expect(hasExpired(lifetime, new Date(9999, 0, 1))).toBe(false);
  });

  it('keeps a key good through its last second', () => {
    expect(hasExpired(weekPass, new Date(expires * 1000))).toBe(false);
    expect(hasExpired(weekPass, new Date(expires * 1000 + 1))).toBe(true);
  });
});

describe('licenceSentence', () => {
  it('says that a lifetime licence has no end date', () => {
    expect(licenceSentence(lifetime, during)).toBe(
      'Your lifetime licence for Batch Replace is active. It has no end date.',
    );
  });

  it('says until when a pass runs', () => {
    expect(licenceSentence(weekPass, during)).toBe(
      'Your 7-day pass for Batch Replace is active until 14:30 on 31 December 2026.',
    );
  });

  it('says when a pass ran out', () => {
    expect(licenceSentence(weekPass, after)).toBe(
      'Your 7-day pass for Batch Replace expired at 14:30 on 31 December 2026.',
    );
  });

  it.each(offers)('names the $plan plan as the pricing page does', ({ plan, name }) => {
    const bought: License = { ...weekPass, products: ['all'], plan, expiresAt: local(2027, 12, 24, 9, 5) };
    expect(licenceSentence(bought, during)).toBe(
      `Your ${name.toLowerCase()} for every tool is active until 09:05 on 24 December 2027.`,
    );
  });

  it('lists several tools in the order the site lists them', () => {
    expect(licenceSentence({ ...lifetime, products: ['xer', 'replace'] }, during)).toBe(
      'Your lifetime licence for Batch Replace and Schedule Viewer is active. It has no end date.',
    );
    expect(licenceSentence({ ...lifetime, products: ['mail', 'access', 'replace'] }, during)).toBe(
      'Your lifetime licence for Batch Replace, Access to Excel and Mailbox Converter is active. It has no end date.',
    );
  });

  it('says every tool for a key that names them all', () => {
    expect(licenceSentence({ ...lifetime, products: ['all'] }, during)).toBe(
      'Your lifetime licence for every tool is active. It has no end date.',
    );
  });
});

describe('otherToolSentence', () => {
  it('says which tool the key was bought for', () => {
    expect(otherToolSentence({ ...lifetime, products: ['access'] })).toBe(
      'Your lifetime licence for Access to Excel does not cover this tool.',
    );
  });
});

describe('refusalSentence', () => {
  it('tells a damaged key from a foreign one', () => {
    expect(refusalSentence('malformed', null)).toMatch(/^This is not a whole licence key\./);
    expect(refusalSentence('bad-signature', null)).toMatch(/^This key was not issued for this site/);
  });

  it('says what an expired key was for and when it ran out', () => {
    expect(refusalSentence('expired', weekPass)).toBe(
      'This key has run out: the 7-day pass for Batch Replace expired at 14:30 on 31 December 2026.',
    );
  });

  it('still says that a key has run out when nothing more is known', () => {
    expect(refusalSentence('expired', null)).toBe('This key has run out.');
  });
});

import { describe, expect, it } from 'vitest';
import { buildTimeScale, timeToX } from '../../src/export/pdf/time-scale';

/** A model time from "2026-03-02" or "2026-03-02 08:00". */
function at(text: string): number {
  return Date.parse(text.length === 10 ? `${text}T00:00:00Z` : `${text.replace(' ', 'T')}:00Z`);
}

describe('buildTimeScale', () => {
  it('divides three months into weeks from Monday, under months', () => {
    // The first date is a Monday, so the scale starts a week before it and no mark touches the edge.
    const scale = buildTimeScale(at('2026-03-02 08:00'), at('2026-05-29 17:00'), 400);
    expect(scale.unit).toBe('week');
    expect([scale.start, scale.end]).toEqual([at('2026-02-23'), at('2026-06-01')]);
    expect(scale.lower).toHaveLength(14);
    expect(scale.lower[0]).toEqual({ start: at('2026-02-23'), end: at('2026-03-02'), labels: ['23'] });
    expect(scale.lower[13]).toEqual({ start: at('2026-05-25'), end: at('2026-06-01'), labels: ['25'] });
    expect(scale.upper).toEqual([
      { start: at('2026-02-23'), end: at('2026-03-01'), labels: ['February 2026', 'Feb 2026', 'Feb 26', 'Feb'] },
      { start: at('2026-03-01'), end: at('2026-04-01'), labels: ['March 2026', 'Mar 2026', 'Mar 26', 'Mar'] },
      { start: at('2026-04-01'), end: at('2026-05-01'), labels: ['April 2026', 'Apr 2026', 'Apr 26', 'Apr'] },
      { start: at('2026-05-01'), end: at('2026-06-01'), labels: ['May 2026', 'May 2026', 'May 26', 'May'] },
    ]);
  });

  it('divides a fortnight into days, with a day to spare on either side', () => {
    const scale = buildTimeScale(at('2026-03-02 08:00'), at('2026-03-13 17:00'), 400);
    expect(scale.unit).toBe('day');
    expect([scale.start, scale.end]).toEqual([at('2026-03-01'), at('2026-03-15')]);
    expect(scale.lower.map((tick) => tick.labels[0])).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14']);
    expect(scale.upper).toHaveLength(1);
  });

  it('divides a year into months, under the year', () => {
    const scale = buildTimeScale(at('2026-01-15'), at('2026-12-20'), 400);
    expect(scale.unit).toBe('month');
    expect([scale.start, scale.end]).toEqual([at('2026-01-01'), at('2027-01-01')]);
    expect(scale.lower.map((tick) => tick.labels)).toEqual([
      ['Jan', 'J'],
      ['Feb', 'F'],
      ['Mar', 'M'],
      ['Apr', 'A'],
      ['May', 'M'],
      ['Jun', 'J'],
      ['Jul', 'J'],
      ['Aug', 'A'],
      ['Sep', 'S'],
      ['Oct', 'O'],
      ['Nov', 'N'],
      ['Dec', 'D'],
    ]);
    expect(scale.upper).toEqual([{ start: at('2026-01-01'), end: at('2027-01-01'), labels: ['2026', '26'] }]);
  });

  it('divides eight years into quarters, under years', () => {
    const scale = buildTimeScale(at('2020-06-01'), at('2028-03-01'), 400);
    expect(scale.unit).toBe('quarter');
    expect([scale.start, scale.end]).toEqual([at('2020-04-01'), at('2028-04-01')]);
    expect(scale.lower).toHaveLength(32);
    expect(scale.lower[0]).toEqual({ start: at('2020-04-01'), end: at('2020-07-01'), labels: ['Q2'] });
    expect(scale.upper.map((tick) => tick.labels[0])).toEqual(['2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027', '2028']);
    expect(scale.upper[0]).toMatchObject({ start: at('2020-04-01'), end: at('2021-01-01') });
  });

  it('divides forty years into years, without a row above', () => {
    const scale = buildTimeScale(at('2000-03-01'), at('2040-03-01'), 400);
    expect(scale.unit).toBe('year');
    expect([scale.start, scale.end]).toEqual([at('1999-01-01'), at('2041-01-01')]);
    expect(scale.lower).toHaveLength(42);
    expect(scale.lower[27].labels).toEqual(['2026', '26']);
    expect(scale.upper).toEqual([]);
  });

  it('gives a single moment the day before it and its own', () => {
    const scale = buildTimeScale(at('2026-03-02 08:00'), at('2026-03-02 08:00'), 400);
    expect([scale.unit, scale.start, scale.end]).toEqual(['day', at('2026-03-01'), at('2026-03-03')]);
  });
});

describe('timeToX', () => {
  const scale = buildTimeScale(at('2026-03-02 08:00'), at('2026-05-29 17:00'), 400);

  it('places a moment by its share of the scale', () => {
    expect(timeToX(scale, at('2026-02-23'), 100, 400)).toBe(100);
    expect(timeToX(scale, at('2026-06-01'), 100, 400)).toBe(500);
    // 13 April is 49 of the scale's 98 days.
    expect(timeToX(scale, at('2026-04-13'), 100, 400)).toBe(300);
  });

  it('keeps a moment outside the scale at the edge of the chart', () => {
    expect(timeToX(scale, at('2025-01-01'), 100, 400)).toBe(100);
    expect(timeToX(scale, at('2027-01-01'), 100, 400)).toBe(500);
  });
});

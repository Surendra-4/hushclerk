import { describe, expect, it } from 'vitest';
import {
  MAX_PX_PER_DAY,
  MS_PER_DAY,
  clampZoom,
  fitPxPerDay,
  scrollAfterZoom,
  startOf,
  startOfNext,
  tiersFor,
  timeAt,
  timelineSpan,
  unitLabels,
  unitsIn,
  xOf,
} from './time-scale';
import type { TimeUnit } from './time-scale';

const at = (year: number, month: number, day: number, hour = 0): number => Date.UTC(year, month - 1, day, hour);
const iso = (time: number): string => new Date(time).toISOString().slice(0, 10);

describe('xOf and timeAt', () => {
  const scale = { origin: at(2026, 3, 1), pxPerDay: 10 };

  it('puts a date as many day-widths from the origin as days have passed', () => {
    expect(xOf(scale, at(2026, 3, 1))).toBe(0);
    expect(xOf(scale, at(2026, 3, 2))).toBe(10);
    expect(xOf(scale, at(2026, 4, 1))).toBe(310);
    expect(xOf(scale, at(2026, 2, 27))).toBe(-20);
  });

  it('places a time of day within its day', () => {
    expect(xOf(scale, at(2026, 3, 2, 12))).toBe(15);
    expect(xOf(scale, at(2026, 3, 2, 8))).toBeCloseTo(13.333, 3);
  });

  it('does not lose an hour where a time zone changes its clocks', () => {
    // 29 March 2026 is 23 hours long in Europe and 25 October is 25; a schedule's days are all 24.
    expect(xOf(scale, at(2026, 3, 30)) - xOf(scale, at(2026, 3, 29))).toBe(10);
    expect(xOf(scale, at(2026, 10, 26)) - xOf(scale, at(2026, 10, 25))).toBe(10);
  });

  it('reads a pixel back as the time it stands for', () => {
    expect(timeAt(scale, 15)).toBe(at(2026, 3, 2, 12));
    for (const time of [at(2025, 12, 31, 17), at(2026, 3, 1), at(2031, 7, 9, 8)]) {
      expect(timeAt(scale, xOf(scale, time))).toBeCloseTo(time, 3);
    }
  });
});

describe('tiersFor', () => {
  it('shows months over days when a day is wide enough for its number', () => {
    expect(tiersFor(48)).toEqual({ upper: 'month', lower: 'day' });
    expect(tiersFor(20)).toEqual({ upper: 'month', lower: 'day' });
  });

  it('shows months over weeks below that', () => {
    expect(tiersFor(19.9)).toEqual({ upper: 'month', lower: 'week' });
    expect(tiersFor(3)).toEqual({ upper: 'month', lower: 'week' });
  });

  it('shows years over months, then years over quarters', () => {
    expect(tiersFor(2.9)).toEqual({ upper: 'year', lower: 'month' });
    expect(tiersFor(0.8)).toEqual({ upper: 'year', lower: 'month' });
    expect(tiersFor(0.79)).toEqual({ upper: 'year', lower: 'quarter' });
    expect(tiersFor(0.25)).toEqual({ upper: 'year', lower: 'quarter' });
  });

  it('shows decades over years once a quarter is too narrow to name', () => {
    expect(tiersFor(0.24)).toEqual({ upper: 'decade', lower: 'year' });
    expect(tiersFor(0.01)).toEqual({ upper: 'decade', lower: 'year' });
  });

  it('never gives the lower tier a cell too narrow to label', () => {
    const narrowest: Record<TimeUnit, number> = { day: 1, week: 7, month: 28, quarter: 90, year: 365, decade: 3652 };
    for (const pxPerDay of [0.25, 0.5, 0.8, 1, 2.9, 3, 10, 19.9, 20, 30, 48]) {
      expect(narrowest[tiersFor(pxPerDay).lower] * pxPerDay).toBeGreaterThanOrEqual(20);
    }
  });
});

describe('startOf and startOfNext', () => {
  // Wednesday 12 August 2026, mid-afternoon.
  const time = at(2026, 8, 12, 15);

  it('finds where each unit begins', () => {
    expect(iso(startOf('day', time))).toBe('2026-08-12');
    expect(iso(startOf('week', time))).toBe('2026-08-10');
    expect(iso(startOf('month', time))).toBe('2026-08-01');
    expect(iso(startOf('quarter', time))).toBe('2026-07-01');
    expect(iso(startOf('year', time))).toBe('2026-01-01');
    expect(iso(startOf('decade', time))).toBe('2020-01-01');
  });

  it('begins every unit at midnight', () => {
    for (const unit of ['day', 'week', 'month', 'quarter', 'year', 'decade'] as const) {
      expect(startOf(unit, time) % MS_PER_DAY).toBe(0);
    }
  });

  it('begins a week on Monday, and leaves a Monday where it is', () => {
    expect(iso(startOf('week', at(2026, 8, 10)))).toBe('2026-08-10');
    expect(iso(startOf('week', at(2026, 8, 16, 23)))).toBe('2026-08-10');
    expect(iso(startOf('week', at(2026, 8, 17)))).toBe('2026-08-17');
    expect(iso(startOf('week', at(1969, 12, 28)))).toBe('1969-12-22');
  });

  it('steps to the unit that follows', () => {
    expect(iso(startOfNext('day', at(2026, 2, 28)))).toBe('2026-03-01');
    expect(iso(startOfNext('week', at(2026, 12, 28)))).toBe('2027-01-04');
    expect(iso(startOfNext('month', at(2026, 12, 1)))).toBe('2027-01-01');
    expect(iso(startOfNext('month', at(2028, 2, 1)))).toBe('2028-03-01');
    expect(iso(startOfNext('quarter', at(2026, 10, 1)))).toBe('2027-01-01');
    expect(iso(startOfNext('year', at(2026, 1, 1)))).toBe('2027-01-01');
    expect(iso(startOfNext('decade', at(2020, 1, 1)))).toBe('2030-01-01');
  });
});

describe('unitsIn', () => {
  it('lists every unit that overlaps the span, starting with the one already under way', () => {
    const months = unitsIn('month', { start: at(2026, 1, 20), end: at(2026, 4, 2) });
    expect(months.map((cell) => iso(cell.start))).toEqual(['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01']);
    expect(iso(months[0].end)).toBe('2026-02-01');
  });

  it('leaves out a unit that begins exactly where the span ends', () => {
    const weeks = unitsIn('week', { start: at(2026, 8, 10), end: at(2026, 8, 24) });
    expect(weeks.map((cell) => iso(cell.start))).toEqual(['2026-08-10', '2026-08-17']);
  });

  it('lays cells end to end without gaps', () => {
    for (const unit of ['day', 'week', 'month', 'quarter', 'year', 'decade'] as const) {
      const cells = unitsIn(unit, { start: at(2019, 11, 5), end: at(2031, 3, 9) });
      for (let i = 1; i < cells.length; i++) expect(cells[i].start).toBe(cells[i - 1].end);
      expect(cells[0].start).toBeLessThanOrEqual(at(2019, 11, 5));
      expect(cells.at(-1)?.end).toBeGreaterThanOrEqual(at(2031, 3, 9));
    }
  });
});

describe('unitLabels', () => {
  it('offers the upper tier a label with its year, and shorter ones for a narrow cell', () => {
    expect(unitLabels('month', at(2026, 3, 1), 'upper')).toEqual(['March 2026', 'Mar 2026', 'Mar']);
    expect(unitLabels('year', at(2026, 1, 1), 'upper')).toEqual(['2026']);
    expect(unitLabels('decade', at(2020, 1, 1), 'upper')).toEqual(['2020s']);
  });

  it('offers the lower tier short labels', () => {
    expect(unitLabels('day', at(2026, 3, 9), 'lower')).toEqual(['9']);
    expect(unitLabels('week', at(2026, 3, 2), 'lower')).toEqual(['02']);
    expect(unitLabels('month', at(2026, 3, 1), 'lower')).toEqual(['Mar', 'M']);
    expect(unitLabels('quarter', at(2026, 10, 1), 'lower')).toEqual(['Q4']);
    expect(unitLabels('year', at(2026, 1, 1), 'lower')).toEqual(['2026', '26']);
  });
});

describe('timelineSpan', () => {
  it('covers every date with a margin on both sides', () => {
    const span = timelineSpan([at(2026, 1, 1), null, at(2026, 4, 11), at(2026, 2, 1)]);
    // 100 days of schedule, so 4 days clear on each side.
    expect(span).toEqual({ start: at(2025, 12, 28), end: at(2026, 4, 15) });
  });

  it('keeps a few days clear around a schedule that is a single date', () => {
    expect(timelineSpan([at(2026, 1, 10)])).toEqual({ start: at(2026, 1, 7), end: at(2026, 1, 13) });
  });

  it('has nothing to cover without a date', () => {
    expect(timelineSpan([])).toBeNull();
    expect(timelineSpan([null, null])).toBeNull();
  });
});

describe('zoom', () => {
  const span = { start: at(2026, 1, 1), end: at(2026, 4, 11) };

  it('fits the whole span into the width', () => {
    const pxPerDay = fitPxPerDay(span, 800);
    expect(pxPerDay).toBe(8);
    expect(xOf({ origin: span.start, pxPerDay }, span.end)).toBe(800);
  });

  it('never zooms further out than the fit, nor further in than the widest day', () => {
    expect(clampZoom(2, 8)).toBe(8);
    expect(clampZoom(20, 8)).toBe(20);
    expect(clampZoom(500, 8)).toBe(MAX_PX_PER_DAY);
  });

  it('stays at the fit when a short schedule already fills the view at more than the widest day', () => {
    expect(clampZoom(10, 120)).toBe(120);
    expect(clampZoom(500, 120)).toBe(120);
  });

  it('keeps the time under the anchor where it was', () => {
    const before = { origin: span.start, pxPerDay: 8 };
    const scrollLeft = 240;
    const anchor = 100;
    const time = timeAt(before, scrollLeft + anchor);
    const after = { origin: span.start, pxPerDay: 20 };
    expect(xOf(after, time) - scrollAfterZoom(scrollLeft, anchor, 8, 20)).toBeCloseTo(anchor, 6);
  });
});

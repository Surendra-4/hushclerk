const MS_PER_DAY = 86_400_000;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

type TimeUnit = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** One period of a row of the time scale. */
export interface TimeTick {
  /** The moment the period starts, as a model time. */
  start: number;
  /** The moment the next period starts. */
  end: number;
  /** What to print in it, longest first: the first that fits is printed, or nothing. */
  labels: string[];
}

/** The time scale above the bars: which stretch of time the chart covers, and how it is divided. */
export interface TimeScale {
  /** The first moment the chart covers and the moment after the last. */
  start: number;
  end: number;
  /** The unit of the finer row. */
  unit: TimeUnit;
  /** The finer row, whose periods also give the grid lines. */
  lower: TimeTick[];
  /** The coarser row above it; empty when the finer row is already in years. */
  upper: TimeTick[];
}

interface UnitRule {
  unit: TimeUnit;
  /** The usual length of one period, in days. */
  days: number;
  /** The narrowest a period may be drawn, in points, for its label to be read. */
  narrowest: number;
  /** The unit of the row above. */
  above: TimeUnit | null;
}

/** From the finest unit to the coarsest; the finest whose periods are wide enough is used. */
const UNITS: UnitRule[] = [
  { unit: 'day', days: 1, narrowest: 9, above: 'month' },
  { unit: 'week', days: 7, narrowest: 12, above: 'month' },
  { unit: 'month', days: 30.44, narrowest: 6, above: 'year' },
  { unit: 'quarter', days: 91.31, narrowest: 9, above: 'year' },
  { unit: 'year', days: 365.25, narrowest: 0, above: null },
];

/** The start of the period of `unit` that `time` falls in. Weeks start on Monday. */
function periodStart(time: number, unit: TimeUnit): number {
  const date = new Date(time);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  switch (unit) {
    case 'day':
      return Math.floor(time / MS_PER_DAY) * MS_PER_DAY;
    case 'week': {
      const day = Math.floor(time / MS_PER_DAY);
      // 1 January 1970 was a Thursday, three days after a Monday.
      return (day - ((((day + 3) % 7) + 7) % 7)) * MS_PER_DAY;
    }
    case 'month':
      return Date.UTC(year, month, 1);
    case 'quarter':
      return Date.UTC(year, month - (month % 3), 1);
    case 'year':
      return Date.UTC(year, 0, 1);
  }
}

function nextPeriod(start: number, unit: TimeUnit): number {
  const date = new Date(start);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  switch (unit) {
    case 'day':
      return start + MS_PER_DAY;
    case 'week':
      return start + 7 * MS_PER_DAY;
    case 'month':
      return Date.UTC(year, month + 1, 1);
    case 'quarter':
      return Date.UTC(year, month + 3, 1);
    case 'year':
      return Date.UTC(year + 1, 0, 1);
  }
}

function labelsOf(start: number, unit: TimeUnit, upper: boolean): string[] {
  const date = new Date(start);
  const year = String(date.getUTCFullYear());
  const shortYear = year.slice(-2);
  const month = MONTHS[date.getUTCMonth()];
  const shortMonth = month.slice(0, 3);
  switch (unit) {
    case 'day':
    case 'week':
      return [String(date.getUTCDate())];
    case 'month':
      return upper ? [`${month} ${year}`, `${shortMonth} ${year}`, `${shortMonth} ${shortYear}`, shortMonth] : [shortMonth, month[0]];
    case 'quarter':
      return [`Q${date.getUTCMonth() / 3 + 1}`];
    case 'year':
      return [year, shortYear];
  }
}

/** The periods of `unit` from `start` to `end`, the first and last cut off at those two moments. */
function ticks(start: number, end: number, unit: TimeUnit, upper: boolean): TimeTick[] {
  const result: TimeTick[] = [];
  for (let from = periodStart(start, unit); from < end; from = nextPeriod(from, unit)) {
    result.push({ start: Math.max(from, start), end: Math.min(nextPeriod(from, unit), end), labels: labelsOf(from, unit, upper) });
  }
  return result;
}

/**
 * The time scale for a chart `width` points wide that must show everything from `first` to
 * `last`. The whole stretch is fitted to the width. It is divided in the finest of days, weeks,
 * months, quarters and years whose periods are still wide enough to label, with months or years
 * in the row above. It starts and ends on a boundary of that finest unit, a little before
 * `first` and after `last`, so that the first and last marks do not touch the edges of the chart.
 */
export function buildTimeScale(first: number, last: number, width: number): TimeScale {
  const margin = Math.max((last - first) / 100, MS_PER_DAY / 2);
  let chosen = UNITS[UNITS.length - 1];
  let start = 0;
  let end = 0;
  for (const rule of UNITS) {
    start = periodStart(first - margin, rule.unit);
    end = nextPeriod(periodStart(last + margin, rule.unit), rule.unit);
    chosen = rule;
    if ((width / ((end - start) / MS_PER_DAY)) * rule.days >= rule.narrowest) break;
  }
  return {
    start,
    end,
    unit: chosen.unit,
    lower: ticks(start, end, chosen.unit, false),
    upper: chosen.above === null ? [] : ticks(start, end, chosen.above, true),
  };
}

/** Where a moment falls in a chart that spans `width` points from `left`, kept within the chart. */
export function timeToX(scale: TimeScale, time: number, left: number, width: number): number {
  const share = (time - scale.start) / (scale.end - scale.start);
  return left + Math.min(1, Math.max(0, share)) * width;
}

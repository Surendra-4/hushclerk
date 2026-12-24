/**
 * The arithmetic of the Gantt chart's time axis, kept free of the DOM: where a date falls in
 * pixels, which calendar units the two tiers of the scale show at a zoom, and where those units
 * begin.
 *
 * A time is the engine's kind of time: milliseconds whose UTC fields hold the wall-clock time
 * written in the file. So every day is 24 hours long and the UTC calendar is the calendar.
 */

export const MS_PER_DAY = 86_400_000;

/** A calendar unit that a tier of the time scale is divided into. */
export type TimeUnit = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'decade';

/** How time maps to pixels: the time at x = 0 and the width of one day. */
export interface TimeScale {
  origin: number;
  pxPerDay: number;
}

/** A stretch of time. */
export interface TimeSpan {
  start: number;
  end: number;
}

/** The two tiers of the time scale: the upper one names the period the lower one divides. */
export interface Tiers {
  upper: TimeUnit;
  lower: TimeUnit;
}

/** The widest a day is drawn. */
export const MAX_PX_PER_DAY = 48;

/** How much one press of a zoom button changes the width of a day. */
export const ZOOM_STEP = 1.6;

/** Share of the dates' own length left clear on each side of them. */
const MARGIN_SHARE = 0.04;
const MIN_MARGIN_DAYS = 3;

/** 1 January 1970 was a Thursday; weeks here begin on Monday. */
const DAYS_FROM_MONDAY_TO_DAY_ZERO = 3;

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
] as const;

/** Distance in pixels from the scale's origin to `time`. */
export function xOf(scale: TimeScale, time: number): number {
  return ((time - scale.origin) / MS_PER_DAY) * scale.pxPerDay;
}

/** The time that falls `x` pixels from the scale's origin. */
export function timeAt(scale: TimeScale, x: number): number {
  return scale.origin + (x / scale.pxPerDay) * MS_PER_DAY;
}

/**
 * The units of the two tiers at a zoom. The lower tier is the finest unit whose cells are still
 * wide enough to carry a label in the chart's text: a day needs about 20 pixels for "30", and so
 * does a week; a month about 22 for its first letter with room to spare; a quarter about 22 for
 * "Q1". Below that the years themselves are the lower tier.
 */
export function tiersFor(pxPerDay: number): Tiers {
  if (pxPerDay >= 20) return { upper: 'month', lower: 'day' };
  if (pxPerDay >= 3) return { upper: 'month', lower: 'week' };
  if (pxPerDay >= 0.8) return { upper: 'year', lower: 'month' };
  if (pxPerDay >= 0.25) return { upper: 'year', lower: 'quarter' };
  return { upper: 'decade', lower: 'year' };
}

/** The moment the `unit` containing `time` begins. */
export function startOf(unit: TimeUnit, time: number): number {
  if (unit === 'day') return Math.floor(time / MS_PER_DAY) * MS_PER_DAY;
  if (unit === 'week') {
    const day = Math.floor(time / MS_PER_DAY);
    const sinceMonday = (((day + DAYS_FROM_MONDAY_TO_DAY_ZERO) % 7) + 7) % 7;
    return (day - sinceMonday) * MS_PER_DAY;
  }
  const date = new Date(time);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (unit === 'month') return Date.UTC(year, month, 1);
  if (unit === 'quarter') return Date.UTC(year, month - (month % 3), 1);
  if (unit === 'year') return Date.UTC(year, 0, 1);
  return Date.UTC(year - (((year % 10) + 10) % 10), 0, 1);
}

/** The moment the unit after the one beginning at `start` begins. */
export function startOfNext(unit: TimeUnit, start: number): number {
  if (unit === 'day') return start + MS_PER_DAY;
  if (unit === 'week') return start + 7 * MS_PER_DAY;
  const date = new Date(start);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (unit === 'month') return Date.UTC(year, month + 1, 1);
  if (unit === 'quarter') return Date.UTC(year, month + 3, 1);
  return Date.UTC(year + (unit === 'year' ? 1 : 10), 0, 1);
}

/**
 * The cells of a tier that show between two times: each `unit` that overlaps the span, earliest
 * first. The first usually begins before the span and the last ends after it.
 */
export function unitsIn(unit: TimeUnit, span: TimeSpan): TimeSpan[] {
  const cells: TimeSpan[] = [];
  for (let start = startOf(unit, span.start); start < span.end; ) {
    const end = startOfNext(unit, start);
    cells.push({ start, end });
    start = end;
  }
  return cells;
}

/**
 * What a cell of the time scale can say, longest first; the chart writes the first that fits.
 * A cell of the upper tier carries its year, because nothing above it does.
 */
export function unitLabels(unit: TimeUnit, start: number, tier: 'upper' | 'lower'): string[] {
  const date = new Date(start);
  const year = date.getUTCFullYear();
  const month = MONTHS[date.getUTCMonth()];
  switch (unit) {
    case 'day':
      return [String(date.getUTCDate())];
    case 'week':
      return [String(date.getUTCDate()).padStart(2, '0')];
    case 'month':
      return tier === 'upper'
        ? [`${month} ${year}`, `${month.slice(0, 3)} ${year}`, month.slice(0, 3)]
        : [month.slice(0, 3), month.slice(0, 1)];
    case 'quarter':
      return [`Q${Math.floor(date.getUTCMonth() / 3) + 1}`];
    case 'year':
      return tier === 'upper' ? [String(year)] : [String(year), String(year).slice(-2)];
    case 'decade':
      return [`${year}s`];
  }
}

/**
 * The stretch of time the chart can be scrolled over: from the earliest to the latest of `times`,
 * with a margin on both sides so that the first and last bars do not touch the edge. Null when
 * there is no date at all.
 */
export function timelineSpan(times: readonly (number | null)[]): TimeSpan | null {
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const time of times) {
    if (time === null) continue;
    if (time < start) start = time;
    if (time > end) end = time;
  }
  if (start > end) return null;
  const margin = Math.max((end - start) * MARGIN_SHARE, MIN_MARGIN_DAYS * MS_PER_DAY);
  return { start: start - margin, end: end + margin };
}

/** The zoom at which the whole of `span` is `width` pixels wide. */
export function fitPxPerDay(span: TimeSpan, width: number): number {
  return (width * MS_PER_DAY) / (span.end - span.start);
}

/**
 * The zoom nearest to `pxPerDay` that the chart allows: never further out than the whole
 * schedule in view (`fit`), and no further in than MAX_PX_PER_DAY unless the fit itself is.
 */
export function clampZoom(pxPerDay: number, fit: number): number {
  return Math.min(Math.max(pxPerDay, fit), Math.max(fit, MAX_PX_PER_DAY));
}

/**
 * Where the chart must be scrolled after a change of zoom so that the time under `anchor`, a
 * distance from the left edge of the view, stays under it.
 */
export function scrollAfterZoom(scrollLeft: number, anchor: number, from: number, to: number): number {
  return (scrollLeft + anchor) * (to / from) - anchor;
}

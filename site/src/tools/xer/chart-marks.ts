/**
 * What the Gantt chart draws for a row, as plain geometry: where a bar begins and ends on the time
 * scale and which of its parts is done. Kept apart from the canvas so that it can be tested, and
 * so that drawing a mark and finding the mark under the pointer agree.
 */
import type { EarlierDates, Row } from './protocol';
import { xOf } from './time-scale';
import type { TimeScale } from './time-scale';

/** A bar is never drawn narrower than this, so that a one-hour activity can still be seen and pointed at. */
export const MIN_BAR_WIDTH = 2;

/** A stretch along the time axis, in pixels from the scale's origin. */
export interface Segment {
  x: number;
  width: number;
}

/** What a row shows in the chart. */
export type RowMarks =
  /** A row without dates. */
  | { kind: 'none' }
  /** A WBS band: one summary bar over everything under it. */
  | { kind: 'band'; bar: Segment }
  /** A milestone: a diamond centred on `x`, filled once it is complete. */
  | { kind: 'milestone'; x: number; done: boolean }
  /** An activity: the part done, the part still to do, or both, with a gap where work is suspended. */
  | { kind: 'bar'; done: Segment | null; rest: Segment | null };

function segment(scale: TimeScale, from: number, to: number): Segment {
  const x = xOf(scale, from);
  return { x, width: Math.max(xOf(scale, to) - x, MIN_BAR_WIDTH) };
}

/** The marks of a row on a time scale. */
export function marksOf(row: Row, scale: TimeScale): RowMarks {
  const { start, finish } = row;
  if (row.kind === 'wbs') {
    return start === null || finish === null ? { kind: 'none' } : { kind: 'band', bar: segment(scale, start, finish) };
  }
  if (row.shape !== 'bar') {
    const at = row.shape === 'startMilestone' ? (start ?? finish) : (finish ?? start);
    return at === null ? { kind: 'none' } : { kind: 'milestone', x: xOf(scale, at), done: row.status === 'completed' };
  }
  if (start === null || finish === null) return { kind: 'none' };
  const { doneEnd, restStart } = row;
  const done = doneEnd !== null && doneEnd > start ? segment(scale, start, doneEnd) : null;
  const rest = restStart !== null && restStart < finish ? segment(scale, restStart, finish) : null;
  // An activity of no length has neither part: it is drawn at its narrowest, as done or as to do.
  if (done === null && rest === null) {
    const sliver = segment(scale, start, finish);
    return row.status === 'completed' ? { kind: 'bar', done: sliver, rest: null } : { kind: 'bar', done: null, rest: sliver };
  }
  return { kind: 'bar', done, rest };
}

/** The earlier version's bar for a row, while two versions are compared: a diamond's centre or a bar. */
export function earlierMarkOf(row: Row, earlier: EarlierDates, scale: TimeScale): RowMarks {
  const { start, finish } = earlier;
  if (row.kind === 'activity' && row.shape !== 'bar') {
    const at = row.shape === 'startMilestone' ? (start ?? finish) : (finish ?? start);
    return at === null ? { kind: 'none' } : { kind: 'milestone', x: xOf(scale, at), done: false };
  }
  return start === null || finish === null
    ? { kind: 'none' }
    : { kind: 'bar', done: null, rest: segment(scale, start, finish) };
}

/**
 * The stretch a row's marks cover, from their left edge to their right. A milestone reaches
 * `milestoneRadius` to either side of its date.
 */
export function extentOf(marks: RowMarks, milestoneRadius: number): Segment | null {
  switch (marks.kind) {
    case 'none':
      return null;
    case 'band':
      return marks.bar;
    case 'milestone':
      return { x: marks.x - milestoneRadius, width: 2 * milestoneRadius };
    case 'bar': {
      const first = marks.done ?? marks.rest;
      const last = marks.rest ?? marks.done;
      if (first === null || last === null) return null;
      return { x: first.x, width: last.x + last.width - first.x };
    }
  }
}

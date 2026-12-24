import { describe, expect, it } from 'vitest';
import { MIN_BAR_WIDTH, earlierMarkOf, extentOf, marksOf } from './chart-marks';
import type { ActivityRow, BandRow } from './protocol';

const at = (day: number, hour = 0): number => Date.UTC(2026, 2, day, hour);

/** Ten pixels to the day, starting on 1 March 2026: day n of March is at (n - 1) * 10. */
const scale = { origin: at(1), pxPerDay: 10 };

function activity(fields: Partial<ActivityRow>): ActivityRow {
  return {
    kind: 'activity',
    outlineIndex: 1,
    level: 1,
    uid: 1,
    activityId: 'A1000',
    name: 'Pour slab',
    shape: 'bar',
    status: 'notStarted',
    start: at(3),
    finish: at(13),
    startMark: null,
    finishMark: null,
    originalDays: 10,
    remainingDays: 10,
    totalFloatDays: 0,
    percentComplete: 0,
    critical: false,
    doneEnd: null,
    restStart: at(3),
    ...fields,
  };
}

const band: BandRow = {
  kind: 'wbs',
  outlineIndex: 0,
  level: 0,
  code: 'P',
  name: 'Project',
  collapsed: false,
  start: at(2),
  finish: at(22),
};

describe('marksOf', () => {
  it('draws an activity that has not started as one bar still to do', () => {
    expect(marksOf(activity({}), scale)).toEqual({ kind: 'bar', done: null, rest: { x: 20, width: 100 } });
  });

  it('draws a completed activity as one bar that is done', () => {
    const row = activity({ status: 'completed', doneEnd: at(13), restStart: null });
    expect(marksOf(row, scale)).toEqual({ kind: 'bar', done: { x: 20, width: 100 }, rest: null });
  });

  it('divides an activity in progress where the done part ends', () => {
    const row = activity({ status: 'inProgress', doneEnd: at(7), restStart: at(7) });
    expect(marksOf(row, scale)).toEqual({
      kind: 'bar',
      done: { x: 20, width: 40 },
      rest: { x: 60, width: 60 },
    });
  });

  it('leaves a gap where work is suspended', () => {
    const row = activity({ status: 'inProgress', doneEnd: at(5), restStart: at(9) });
    expect(marksOf(row, scale)).toEqual({
      kind: 'bar',
      done: { x: 20, width: 20 },
      rest: { x: 80, width: 40 },
    });
  });

  it('places the ends of a bar at their time of day', () => {
    const row = activity({ start: at(3, 8), finish: at(3, 17), restStart: at(3, 8) });
    const marks = marksOf(row, scale);
    expect(marks.kind).toBe('bar');
    if (marks.kind !== 'bar' || marks.rest === null) return;
    expect(marks.rest.x).toBeCloseTo(20 + 10 / 3, 6);
    expect(marks.rest.width).toBeCloseTo(3.75, 6);
  });

  it('gives an activity of no length a bar that can still be seen', () => {
    const open = activity({ finish: at(3), restStart: at(3) });
    expect(marksOf(open, scale)).toEqual({ kind: 'bar', done: null, rest: { x: 20, width: MIN_BAR_WIDTH } });
    const closed = activity({ finish: at(3), status: 'completed', doneEnd: at(3), restStart: null });
    expect(marksOf(closed, scale)).toEqual({ kind: 'bar', done: { x: 20, width: MIN_BAR_WIDTH }, rest: null });
  });

  it('draws a start milestone at its start and a finish milestone at its finish', () => {
    const start = activity({ shape: 'startMilestone', start: at(3), finish: at(3, 17) });
    expect(marksOf(start, scale)).toEqual({ kind: 'milestone', x: 20, done: false });
    const finish = activity({ shape: 'finishMilestone', start: at(12), finish: at(13), status: 'completed' });
    expect(marksOf(finish, scale)).toEqual({ kind: 'milestone', x: 120, done: true });
  });

  it('draws a band from the earliest start to the latest finish under it', () => {
    expect(marksOf(band, scale)).toEqual({ kind: 'band', bar: { x: 10, width: 200 } });
  });

  it('draws nothing for a row without dates', () => {
    expect(marksOf(activity({ start: null, finish: null, restStart: null }), scale)).toEqual({ kind: 'none' });
    expect(marksOf({ ...band, start: null, finish: null }, scale)).toEqual({ kind: 'none' });
    expect(marksOf(activity({ shape: 'finishMilestone', start: null, finish: null }), scale)).toEqual({ kind: 'none' });
  });
});

describe('earlierMarkOf', () => {
  it('draws the earlier dates of an activity as one bar', () => {
    expect(earlierMarkOf(activity({}), { start: at(2), finish: at(9) }, scale)).toEqual({
      kind: 'bar',
      done: null,
      rest: { x: 10, width: 70 },
    });
  });

  it('draws the earlier date of a milestone as a diamond', () => {
    const row = activity({ shape: 'finishMilestone' });
    expect(earlierMarkOf(row, { start: at(8), finish: at(9) }, scale)).toEqual({ kind: 'milestone', x: 80, done: false });
  });

  it('draws nothing when the earlier version has no dates for the row', () => {
    expect(earlierMarkOf(activity({}), { start: null, finish: at(9) }, scale)).toEqual({ kind: 'none' });
  });
});

describe('extentOf', () => {
  it('spans both parts of a bar, gap included', () => {
    const row = activity({ status: 'inProgress', doneEnd: at(5), restStart: at(9) });
    expect(extentOf(marksOf(row, scale), 6)).toEqual({ x: 20, width: 100 });
  });

  it('reaches a radius to each side of a milestone', () => {
    expect(extentOf({ kind: 'milestone', x: 120, done: false }, 6)).toEqual({ x: 114, width: 12 });
  });

  it('is the bar of a band, and nothing for a row without marks', () => {
    expect(extentOf(marksOf(band, scale), 6)).toEqual({ x: 10, width: 200 });
    expect(extentOf({ kind: 'none' }, 6)).toBeNull();
  });
});

import type { Activity, Constraint } from '../model/types';
import type { DayCounter } from './day-counts';
import type { ScheduleVersion } from './schedule-version';
import type { ActivityChanges, DateChange, Duration, ValueChange } from './types';

function sameMoment(a: Date | null, b: Date | null): boolean {
  return a === null ? b === null : b !== null && a.getTime() === b.getTime();
}

function sameConstraint(a: Constraint | null, b: Constraint | null): boolean {
  if (a === null || b === null) return a === b;
  return a.type === b.type && sameMoment(a.date, b.date);
}

function dateChange(
  before: Date | null,
  after: Date | null,
  days: DayCounter,
  calendarUid: number | null,
): DateChange | undefined {
  if (sameMoment(before, after)) return undefined;
  return { before, after, slip: before === null || after === null ? null : days.between(before, after, calendarUid) };
}

/**
 * A duration differs when either figure does: the hours P6 stores, or the days it shows, which
 * also move when the same hours are measured on a calendar with a different length of day.
 */
function durationChange(before: Duration, after: Duration): ValueChange<Duration> | undefined {
  return before.hours === after.hours && before.days === after.days ? undefined : { before, after };
}

function totalFloat(activity: Activity): Duration | null {
  return activity.totalFloatHours === null || activity.totalFloatDays === null
    ? null
    : { hours: activity.totalFloatHours, days: activity.totalFloatDays };
}

function valueChange<T>(before: T, after: T): ValueChange<T> | undefined {
  return before === after ? undefined : { before, after };
}

/**
 * The fields in which the later version of an activity differs from the earlier one, or
 * undefined when it differs in none. Values are compared exactly as the files hold them: a
 * start that moved by an hour within the same day is a change, with a slip of 0 calendar days.
 *
 * Working days are counted on the activity's later calendar, through `days`.
 */
export function activityChanges(
  earlier: Activity,
  later: Activity,
  before: ScheduleVersion,
  after: ScheduleVersion,
  days: DayCounter,
): ActivityChanges | undefined {
  const changes: ActivityChanges = {};

  const start = dateChange(earlier.start, later.start, days, later.calendarUid);
  if (start !== undefined) changes.start = start;
  const finish = dateChange(earlier.finish, later.finish, days, later.calendarUid);
  if (finish !== undefined) changes.finish = finish;

  const originalDuration = durationChange(
    { hours: earlier.originalDurationHours, days: earlier.originalDurationDays },
    { hours: later.originalDurationHours, days: later.originalDurationDays },
  );
  if (originalDuration !== undefined) changes.originalDuration = originalDuration;
  const remainingDuration = durationChange(
    { hours: earlier.remainingDurationHours, days: earlier.remainingDurationDays },
    { hours: later.remainingDurationHours, days: later.remainingDurationDays },
  );
  if (remainingDuration !== undefined) changes.remainingDuration = remainingDuration;

  const floatBefore = totalFloat(earlier);
  const floatAfter = totalFloat(later);
  if (floatBefore?.hours !== floatAfter?.hours || floatBefore?.days !== floatAfter?.days) {
    changes.totalFloat = { before: floatBefore, after: floatAfter };
  }

  const percentComplete = valueChange(earlier.percentComplete, later.percentComplete);
  if (percentComplete !== undefined) changes.percentComplete = percentComplete;
  const status = valueChange(earlier.status, later.status);
  if (status !== undefined) changes.status = status;

  const calendar = valueChange(
    earlier.calendarUid === null ? null : (before.calendarNames.get(earlier.calendarUid) ?? null),
    later.calendarUid === null ? null : (after.calendarNames.get(later.calendarUid) ?? null),
  );
  if (calendar !== undefined) changes.calendar = calendar;

  if (!sameConstraint(earlier.primaryConstraint, later.primaryConstraint)) {
    changes.primaryConstraint = { before: earlier.primaryConstraint, after: later.primaryConstraint };
  }
  if (!sameConstraint(earlier.secondaryConstraint, later.secondaryConstraint)) {
    changes.secondaryConstraint = { before: earlier.secondaryConstraint, after: later.secondaryConstraint };
  }

  const name = valueChange(earlier.name, later.name);
  if (name !== undefined) changes.name = name;

  const placeBefore = earlier.wbsUid === null ? undefined : before.wbsPlaces.get(earlier.wbsUid);
  const placeAfter = later.wbsUid === null ? undefined : after.wbsPlaces.get(later.wbsUid);
  if (placeBefore?.path !== placeAfter?.path) {
    changes.wbs = { before: placeBefore?.code ?? null, after: placeAfter?.code ?? null };
  }

  const type = valueChange(earlier.type, later.type);
  if (type !== undefined) changes.type = type;
  const critical = valueChange(earlier.critical, later.critical);
  if (critical !== undefined) changes.critical = critical;

  return Object.keys(changes).length === 0 ? undefined : changes;
}

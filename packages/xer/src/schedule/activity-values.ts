import type { Activity, CriticalDefinition, Project } from '../model/types';
import type { CalendarSet } from './calendar-set';
import type { WorkCalendar } from './work-calendar';

/** What P6 assumes for a day when no calendar says otherwise. */
const STANDARD_HOURS_PER_DAY = 8;

/** Calendar arithmetic leaves float noise in the last places; hours are kept to a millionth. */
function tidy(hours: number): number {
  return Math.round(hours * 1e6) / 1e6;
}

function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

/**
 * Actual Duration, which the file does not store: the working time on the activity's calendar
 * from the actual start to the actual finish or, while the activity is in progress, to the data
 * date. Time between a suspend date and the resume date does not count, and an activity that is
 * suspended and not resumed stops counting at the suspend date.
 */
function actualDurationHours(activity: Activity, dataDate: Date | null, calendar: WorkCalendar | undefined): number {
  if (activity.status === 'notStarted' || activity.actualStart === null || calendar === undefined) return 0;
  const start = activity.actualStart.getTime();
  const until = activity.status === 'completed' ? activity.actualFinish : dataDate;
  const end = until === null ? start : until.getTime();
  if (end <= start) return 0;
  if (activity.suspendDate === null) return tidy(calendar.hoursBetween(start, end));
  const suspend = clamp(activity.suspendDate.getTime(), start, end);
  const resume = activity.resumeDate === null ? end : clamp(activity.resumeDate.getTime(), suspend, end);
  return tidy(calendar.hoursBetween(start, suspend) + calendar.hoursBetween(resume, end));
}

function isCritical(activity: Activity, definition: CriticalDefinition): boolean {
  if (activity.status === 'completed') return false;
  if (definition.by === 'longestPath') return activity.longestPath;
  return activity.totalFloatHours !== null && activity.totalFloatHours <= definition.thresholdHours;
}

/**
 * Fills in what an activity row cannot say on its own: durations and float in days of the
 * activity's calendar, the actual and at-completion durations, and whether it is critical.
 *
 * An activity without a calendar in the file is measured on the project's default calendar; with
 * neither, a day is 8 hours and the actual duration stays 0.
 */
export function deriveActivityValues(project: Project, calendars: CalendarSet): void {
  const defaultHoursPerDay = calendars.hoursPerDay(project.defaultCalendarUid) ?? STANDARD_HOURS_PER_DAY;
  const defaultCalendar = calendars.work(project.defaultCalendarUid);
  for (const activity of project.activities) {
    const hoursPerDay = calendars.hoursPerDay(activity.calendarUid) ?? defaultHoursPerDay;
    const calendar = calendars.work(activity.calendarUid) ?? defaultCalendar;

    activity.actualDurationHours = actualDurationHours(activity, project.dataDate, calendar);
    activity.atCompletionDurationHours = tidy(activity.actualDurationHours + activity.remainingDurationHours);
    activity.originalDurationDays = activity.originalDurationHours / hoursPerDay;
    activity.remainingDurationDays = activity.remainingDurationHours / hoursPerDay;
    activity.actualDurationDays = activity.actualDurationHours / hoursPerDay;
    activity.atCompletionDurationDays = activity.atCompletionDurationHours / hoursPerDay;
    activity.totalFloatDays = activity.totalFloatHours === null ? null : activity.totalFloatHours / hoursPerDay;
    activity.freeFloatDays = activity.freeFloatHours === null ? null : activity.freeFloatHours / hoursPerDay;
    activity.critical = isCritical(activity, project.criticalDefinition);
  }
}

import type { Calendar } from '../model/types';
import { createWorkCalendar, type WorkCalendar } from '../schedule/work-calendar';
import type { DayCount } from './types';

const MS_PER_DAY = 86_400_000;

/**
 * Calendar days from one date to another: the day of `to` minus the day of `from`, whatever
 * their times of day. Model dates hold wall-clock time in their UTC fields, so a day is a whole
 * multiple of 24 hours.
 */
function calendarDaysBetween(from: Date, to: Date): number {
  return Math.floor(to.getTime() / MS_PER_DAY) - Math.floor(from.getTime() / MS_PER_DAY);
}

/** Calendar arithmetic leaves float noise in the last places; adding 0 turns a rounded -0 into 0. */
function tidy(days: number): number {
  return Math.round(days * 1e6) / 1e6 + 0;
}

/** Counts how far a date moved, on the calendars of one file. */
export interface DayCounter {
  /** Working days are counted on the calendar named; they are null when the file does not have it. */
  between(from: Date, to: Date, calendarUid: number | null): DayCount;
}

export function createDayCounter(calendars: readonly Calendar[]): DayCounter {
  const byUid = new Map<number, Calendar>();
  for (const calendar of calendars) byUid.set(calendar.uid, calendar);
  const compiled = new Map<number, WorkCalendar>();

  const workCalendar = (calendar: Calendar): WorkCalendar => {
    let work = compiled.get(calendar.uid);
    if (work === undefined) {
      const base = calendar.baseCalendarUid === null ? undefined : byUid.get(calendar.baseCalendarUid);
      work = createWorkCalendar(calendar, base);
      compiled.set(calendar.uid, work);
    }
    return work;
  };

  return {
    between(from, to, calendarUid) {
      const calendar = calendarUid === null ? undefined : byUid.get(calendarUid);
      const workingDays =
        calendar === undefined
          ? null
          : tidy(workCalendar(calendar).hoursBetween(from.getTime(), to.getTime()) / calendar.hoursPerDay);
      return { calendarDays: calendarDaysBetween(from, to), workingDays };
    },
  };
}

import type { Calendar } from '../model/types';
import { createWorkCalendar, type WorkCalendar } from './work-calendar';

/** The calendars of a file, compiled for arithmetic on first use. */
export interface CalendarSet {
  /** Undefined when `uid` is null or names no calendar of the file. */
  work(uid: number | null): WorkCalendar | undefined;
  /** The hours the calendar counts as a day; undefined when `uid` is null or names no calendar. */
  hoursPerDay(uid: number | null): number | undefined;
}

export function createCalendarSet(calendars: readonly Calendar[]): CalendarSet {
  const byUid = new Map<number, Calendar>();
  for (const calendar of calendars) byUid.set(calendar.uid, calendar);
  const compiled = new Map<number, WorkCalendar>();

  return {
    work(uid) {
      if (uid === null) return undefined;
      let work = compiled.get(uid);
      if (work === undefined) {
        const calendar = byUid.get(uid);
        if (calendar === undefined) return undefined;
        const base = calendar.baseCalendarUid === null ? undefined : byUid.get(calendar.baseCalendarUid);
        work = createWorkCalendar(calendar, base);
        compiled.set(uid, work);
      }
      return work;
    },
    hoursPerDay: (uid) => (uid === null ? undefined : byUid.get(uid)?.hoursPerDay),
  };
}

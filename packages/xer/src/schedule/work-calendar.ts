import type { Calendar, WorkPeriod } from '../model/types';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const MINUTES_PER_DAY = 1440;
/** 1 January 1970 was a Thursday; weekdays count from Sunday as 0. */
const WEEKDAY_OF_DAY_ZERO = 4;
/** How far from its starting point a search for working time goes before giving up: about 500 years. */
const SEARCH_LIMIT_DAYS = 200_000;
/**
 * Hours such as 7.2 do not turn into a whole number of minutes in floating point (432.00000000000006).
 * Without a tolerance that sliver would push a finish from 17:00 to 08:00 the next working day.
 */
const TOLERANCE_MINUTES = 1e-6;

/**
 * Working-time arithmetic on one calendar. Times are milliseconds holding a wall-clock time as
 * UTC, the same convention as the Dates of the model, so `date.getTime()` goes in and
 * `new Date(result)` comes out.
 */
export interface WorkCalendar {
  /** Hours of working time from one moment to another; negative when `to` is before `from`. */
  hoursBetween(from: number, to: number): number;
  /**
   * The moment at which `hours` of work that began at `from` are finished or, for negative
   * hours, the moment at which work finishing at `from` must begin. Null when the calendar has
   * no such working time.
   */
  addHours(from: number, hours: number): number | null;
  /** `time` itself if work can be done then, otherwise the next moment at which it can. */
  nextWorkStart(time: number): number | null;
  /** `time` itself if work can end then, otherwise the last moment before it at which it could. */
  previousWorkFinish(time: number): number | null;
}

function minutesIn(periods: readonly WorkPeriod[]): number {
  let minutes = 0;
  for (const period of periods) minutes += period.finish - period.start;
  return minutes;
}

/** Working minutes of a day before `minute`. */
function minutesBefore(periods: readonly WorkPeriod[], minute: number): number {
  let minutes = 0;
  for (const period of periods) {
    if (minute <= period.start) break;
    minutes += Math.min(minute, period.finish) - period.start;
  }
  return minutes;
}

function weekdayOf(day: number): number {
  const shifted = day + WEEKDAY_OF_DAY_ZERO;
  return shifted - Math.floor(shifted / 7) * 7;
}

function dayOf(time: number): number {
  return Math.floor(time / MS_PER_DAY);
}

/**
 * The first day for which `reached` holds, given that it holds from some day on and not before.
 * Searches outwards from `near` in doubling steps, then halves the bracket. Null when there is
 * no such day within reach, as on a calendar whose working time has run out.
 */
function firstDay(near: number, reached: (day: number) => boolean): number | null {
  let low: number;
  let high: number;
  let step = 1;
  if (reached(near)) {
    high = near;
    low = near - 1;
    while (reached(low)) {
      if (near - low > SEARCH_LIMIT_DAYS) return null;
      high = low;
      low -= step;
      step *= 2;
    }
  } else {
    low = near;
    high = near + 1;
    while (!reached(high)) {
      if (high - near > SEARCH_LIMIT_DAYS) return null;
      low = high;
      high += step;
      step *= 2;
    }
  }
  while (high - low > 1) {
    const middle = low + Math.floor((high - low) / 2);
    if (reached(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/**
 * Compiles a calendar for arithmetic. `base` is the calendar it inherits holidays and exceptions
 * from, if any: an exception of the base applies on every day the calendar has none of its own.
 *
 * The work done up to any moment is a running total that can be had without walking the days in
 * between: whole weeks times the minutes of a week, plus the part week, plus a correction for
 * the exceptions before that day, kept as a prefix sum over the sorted exceptions. Every
 * operation is then a difference of two totals or a binary search for the day a total falls in,
 * so a relationship with two years of float costs the same as one with none.
 */
export function createWorkCalendar(calendar: Calendar, base?: Calendar): WorkCalendar {
  return compile(calendar.week, [...(base?.exceptions ?? []), ...calendar.exceptions]);
}

/** P6's 24 Hour Calendar choice for relationship lag: every minute of every day. */
export function createContinuousCalendar(): WorkCalendar {
  const wholeDay: readonly WorkPeriod[] = [{ start: 0, finish: MINUTES_PER_DAY }];
  return compile([wholeDay, wholeDay, wholeDay, wholeDay, wholeDay, wholeDay, wholeDay], []);
}

function compile(
  week: readonly (readonly WorkPeriod[])[],
  exceptions: readonly { date: Date; work: readonly WorkPeriod[] }[],
): WorkCalendar {
  // minutesBeforeWeekday[d] is the work from Sunday up to, not including, weekday d.
  const minutesBeforeWeekday = [0];
  for (let weekday = 0; weekday < 7; weekday++) {
    minutesBeforeWeekday.push(minutesBeforeWeekday[weekday] + minutesIn(week[weekday]));
  }
  const minutesPerWeek = minutesBeforeWeekday[7];

  // Later entries win, which is what lets a calendar's own exception replace its base's.
  const workOnDay = new Map<number, readonly WorkPeriod[]>();
  for (const exception of exceptions) workOnDay.set(dayOf(exception.date.getTime()), exception.work);
  const exceptionDays = [...workOnDay.keys()].sort((a, b) => a - b);
  // correctionBefore[i] is what the first i exceptions add to (or take from) the weekly pattern.
  const correctionBefore = [0];
  for (let i = 0; i < exceptionDays.length; i++) {
    const day = exceptionDays[i];
    const change = minutesIn(workOnDay.get(day) ?? []) - minutesIn(week[weekdayOf(day)]);
    correctionBefore.push(correctionBefore[i] + change);
  }

  /** How many exceptions fall before `day`. */
  const exceptionsBefore = (day: number): number => {
    let low = 0;
    let high = exceptionDays.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (exceptionDays[middle] < day) low = middle + 1;
      else high = middle;
    }
    return low;
  };

  /** Working minutes from day zero up to, not including, `day`; negative before day zero. */
  const minutesBeforeDay = (day: number): number => {
    const shifted = day + WEEKDAY_OF_DAY_ZERO;
    const weeks = Math.floor(shifted / 7);
    return weeks * minutesPerWeek + minutesBeforeWeekday[shifted - weeks * 7] + correctionBefore[exceptionsBefore(day)];
  };

  const periodsOn = (day: number): readonly WorkPeriod[] => workOnDay.get(day) ?? week[weekdayOf(day)];

  const minutesBeforeTime = (time: number): number => {
    const day = dayOf(time);
    return minutesBeforeDay(day) + minutesBefore(periodsOn(day), (time - day * MS_PER_DAY) / MS_PER_MINUTE);
  };

  /** The moment the running total first reaches `total`: the end of the minute of work that completes it. */
  const earliestAt = (total: number, near: number): number | null => {
    const day = firstDay(near, (candidate) => minutesBeforeDay(candidate + 1) >= total - TOLERANCE_MINUTES);
    if (day === null) return null;
    let remaining = total - minutesBeforeDay(day);
    for (const period of periodsOn(day)) {
      const length = period.finish - period.start;
      if (remaining <= length + TOLERANCE_MINUTES) {
        return day * MS_PER_DAY + Math.round((period.start + Math.min(remaining, length)) * MS_PER_MINUTE);
      }
      remaining -= length;
    }
    return null;
  };

  /** The last moment at which the running total is still `total`: the start of the next minute of work. */
  const latestAt = (total: number, near: number): number | null => {
    const day = firstDay(near, (candidate) => minutesBeforeDay(candidate + 1) > total + TOLERANCE_MINUTES);
    if (day === null) return null;
    let remaining = Math.max(0, total - minutesBeforeDay(day));
    for (const period of periodsOn(day)) {
      const length = period.finish - period.start;
      if (remaining < length - TOLERANCE_MINUTES) {
        return day * MS_PER_DAY + Math.round((period.start + remaining) * MS_PER_MINUTE);
      }
      remaining -= length;
    }
    return null;
  };

  return {
    hoursBetween: (from, to) => (minutesBeforeTime(to) - minutesBeforeTime(from)) / 60,
    addHours: (from, hours) => {
      if (hours === 0) return from;
      const total = minutesBeforeTime(from) + hours * 60;
      return hours > 0 ? earliestAt(total, dayOf(from)) : latestAt(total, dayOf(from));
    },
    nextWorkStart: (time) => latestAt(minutesBeforeTime(time), dayOf(time)),
    previousWorkFinish: (time) => earliestAt(minutesBeforeTime(time), dayOf(time)),
  };
}

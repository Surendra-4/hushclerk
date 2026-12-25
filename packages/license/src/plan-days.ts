import type { LicensePlan } from './api';

/**
 * How many days a key of each plan runs, counted from the moment it is made. A month and a year are
 * sold by those names, so a key never ends before the calendar does: the longest month has 31 days,
 * and a year with a leap day has 366. A lifetime key has no end.
 */
export const PLAN_DAYS: Readonly<Record<Exclude<LicensePlan, 'lifetime'>, number>> = {
  week: 7,
  month: 31,
  year: 366,
};

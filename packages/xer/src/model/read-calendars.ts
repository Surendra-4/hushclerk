import { parseCalendarData } from '../parse/calendar-data';
import type { RowReader } from '../parse/table-scanner';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { CALENDAR_TYPES, readCode } from './p6-codes';
import type { Calendar, WorkPeriod } from './types';

const STANDARD_HOURS_PER_DAY = 8;
const STANDARD_DAYS_PER_WEEK = 5;

/**
 * The working week assumed for a calendar whose working time cannot be read: as many days as its
 * hours per week come to, from Monday (all seven from Sunday), each of its hours per day from
 * 08:00. Files written by tools other than P6 often give those two figures and nothing else.
 */
function standardWeek(hoursPerDay: number | null, hoursPerWeek: number | null): WorkPeriod[][] {
  const hours = hoursPerDay !== null && hoursPerDay > 0 ? Math.min(hoursPerDay, 24) : STANDARD_HOURS_PER_DAY;
  const days =
    hoursPerWeek !== null && hoursPerWeek > 0
      ? Math.min(7, Math.max(1, Math.round(hoursPerWeek / hours)))
      : STANDARD_DAYS_PER_WEEK;
  const start = hours <= 16 ? 8 * 60 : 0;
  const firstDay = days === 7 ? 0 : 1;
  return Array.from({ length: 7 }, (_, weekday) =>
    weekday >= firstDay && weekday < firstDay + days ? [{ start, finish: start + Math.round(hours * 60) }] : [],
  );
}

/** The average length of the working days of a week, for a calendar that does not say what a day is. */
function hoursOfWorkingDay(week: readonly WorkPeriod[][]): number {
  let minutes = 0;
  let days = 0;
  for (const periods of week) {
    if (periods.length === 0) continue;
    days++;
    for (const period of periods) minutes += period.finish - period.start;
  }
  return days === 0 ? STANDARD_HOURS_PER_DAY : minutes / days / 60;
}

export function readCalendarRows(rows: RowReader, calendars: Calendar[], ids: Ids, issues: Issues): void {
  const uidColumn = rows.column('clndr_id');
  const nameColumn = rows.column('clndr_name');
  const typeColumn = rows.column('clndr_type');
  const projectColumn = rows.column('proj_id');
  const baseColumn = rows.column('base_clndr_id');
  const defaultColumn = rows.column('default_flag');
  const hoursPerDayColumn = rows.column('day_hr_cnt');
  const hoursPerWeekColumn = rows.column('week_hr_cnt');
  const dataColumn = rows.column('clndr_data');

  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'calendar');
    if (uid === null) {
      issues.add('bad-rows', 'CALENDAR');
      continue;
    }
    const hoursPerDay = rows.number(hoursPerDayColumn);
    const data = parseCalendarData(rows.text(dataColumn));
    if (data === undefined) issues.add('unreadable-calendars', null);
    const week = data?.week ?? standardWeek(hoursPerDay, rows.number(hoursPerWeekColumn));
    calendars.push({
      uid,
      name: rows.text(nameColumn),
      type: readCode(rows, typeColumn, CALENDAR_TYPES, 'global'),
      projectUid: ids.read(rows, projectColumn, 'project'),
      baseCalendarUid: ids.read(rows, baseColumn, 'calendar'),
      isDefault: rows.flag(defaultColumn),
      hoursPerDay: hoursPerDay !== null && hoursPerDay > 0 ? hoursPerDay : hoursOfWorkingDay(week),
      week,
      exceptions: data?.exceptions ?? [],
    });
  }
}

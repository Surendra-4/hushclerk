import { describe, expect, it } from 'vitest';
import { createWorkCalendar } from '../src/index';
import type { Calendar, WorkCalendar } from '../src/index';
import { at, readFixture } from './support';

const file = readFixture();

function calendarNamed(name: string): Calendar {
  const calendar = file.calendars.find((candidate) => candidate.name === name);
  if (calendar === undefined) throw new Error(`No calendar ${name}`);
  return calendar;
}

const standard = calendarNamed('Standard 5 jours');
const sixDay = calendarNamed('6 jours – 10 h');
const backfill = calendarNamed('Remblais (jour)');
const roundTheClock = calendarNamed('24 h/24');

function hours(calendar: WorkCalendar, from: string, to: string): number {
  return calendar.hoursBetween(at(from).getTime(), at(to).getTime());
}

function add(calendar: WorkCalendar, from: string, amount: number): Date | null {
  const time = calendar.addHours(at(from).getTime(), amount);
  return time === null ? null : new Date(time);
}

describe('calendars as the file describes them', () => {
  it('reads the working week, Sunday first, in minutes after midnight', () => {
    const day = [
      { start: 480, finish: 720 },
      { start: 780, finish: 1020 },
    ];
    expect(standard).toMatchObject({ uid: 1, type: 'global', isDefault: true, hoursPerDay: 8, baseCalendarUid: null });
    expect(standard.week).toEqual([[], day, day, day, day, day, []]);
  });

  it('reads a period written finish first, and a whole day written as 00:00 to 00:00', () => {
    // The six-day calendar writes its afternoons as (f|18:00|s|13:00).
    expect(sixDay.week[6]).toEqual([
      { start: 420, finish: 720 },
      { start: 780, finish: 1080 },
    ]);
    expect(roundTheClock.week).toEqual(Array.from({ length: 7 }, () => [{ start: 0, finish: 1440 }]));
    expect(roundTheClock.hoursPerDay).toBe(24);
  });

  it('reads exceptions from their day serials: a day off, and a day with its own hours', () => {
    // 46109 and 46115 count days from 30 December 1899.
    expect(standard.exceptions).toEqual([
      { date: new Date('2026-03-28T00:00:00Z'), work: [{ start: 480, finish: 720 }] },
      { date: new Date('2026-04-03T00:00:00Z'), work: [] },
    ]);
  });

  it('ties a project calendar to its project and to the calendar it inherits from', () => {
    expect(backfill).toMatchObject({ type: 'project', projectUid: 100, baseCalendarUid: 1, isDefault: false });
    expect(backfill.exceptions).toEqual([{ date: new Date('2026-03-20T00:00:00Z'), work: [{ start: 480, finish: 720 }] }]);
  });
});

describe('working-time arithmetic', () => {
  const work = createWorkCalendar(standard);

  it('counts working hours between two moments, skipping breaks, nights and weekends', () => {
    expect(hours(work, '2026-03-16 08:00', '2026-03-16 17:00')).toBe(8);
    expect(hours(work, '2026-03-16 10:00', '2026-03-16 14:30')).toBe(3.5);
    expect(hours(work, '2026-03-20 17:00', '2026-03-23 08:00')).toBe(0);
    expect(hours(work, '2026-03-09 08:00', '2026-03-16 08:00')).toBe(40);
    expect(hours(work, '2026-03-16 08:00', '2026-03-09 08:00')).toBe(-40);
  });

  it('honours exceptions: a Saturday worked in the morning and a Friday off', () => {
    // Thu 26 from 15:00 (2 h), Fri 27 (8 h), Sat 28 worked 08:00 to 12:00 (4 h).
    expect(hours(work, '2026-03-26 15:00', '2026-03-30 08:00')).toBe(14);
    // Thu 2 April 17:00 plus 8 h: Good Friday is off, so the whole of Monday 6.
    expect(add(work, '2026-04-02 17:00', 8)).toEqual(at('2026-04-06 17:00'));
  });

  it('adds work forwards to the moment it is finished, never to the start of the next day', () => {
    expect(add(work, '2026-03-16 08:00', 8)).toEqual(at('2026-03-16 17:00'));
    expect(add(work, '2026-03-16 08:00', 4)).toEqual(at('2026-03-16 12:00'));
    expect(add(work, '2026-03-25 17:00', 16)).toEqual(at('2026-03-27 17:00'));
    expect(add(work, '2026-03-16 08:00', 0)).toEqual(at('2026-03-16 08:00'));
    expect(add(work, '2026-03-16 08:48', 7.2)).toEqual(at('2026-03-16 17:00'));
    // Hours that come out of a division carry float noise: a hair over four hours still ends at
    // noon, not at 13:00 after the break.
    expect(add(work, '2026-03-16 08:00', 4 + 1e-9)).toEqual(at('2026-03-16 12:00'));
  });

  it('takes work away backwards to the moment it must begin, never to the end of the day before', () => {
    expect(add(work, '2026-03-24 17:00', -16)).toEqual(at('2026-03-23 08:00'));
    expect(add(work, '2026-03-23 08:00', -8)).toEqual(at('2026-03-20 08:00'));
    expect(add(work, '2026-03-26 15:00', -24)).toEqual(at('2026-03-23 15:00'));
  });

  it('finds the next moment work can start and the last moment it could finish', () => {
    const saturday = at('2026-03-21 10:00').getTime();
    expect(work.nextWorkStart(saturday)).toBe(at('2026-03-23 08:00').getTime());
    expect(work.previousWorkFinish(saturday)).toBe(at('2026-03-20 17:00').getTime());
    // A moment inside working time is its own answer; the end of a period can finish work but not start it.
    const tuesday = at('2026-03-17 10:00').getTime();
    expect(work.nextWorkStart(tuesday)).toBe(tuesday);
    expect(work.previousWorkFinish(tuesday)).toBe(tuesday);
    expect(work.nextWorkStart(at('2026-03-17 12:00').getTime())).toBe(at('2026-03-17 13:00').getTime());
    expect(work.previousWorkFinish(at('2026-03-17 13:00').getTime())).toBe(at('2026-03-17 12:00').getTime());
  });

  it('works across years without walking the days', () => {
    // 52 weeks of 40 h from Monday 5 January 2026, plus the Saturday morning worked, less Good Friday.
    expect(hours(work, '2026-01-05 08:00', '2027-01-04 08:00')).toBe(52 * 40 + 4 - 8);
    expect(add(work, '2026-01-05 08:00', 52 * 40 + 4 - 8)).toEqual(at('2027-01-01 17:00'));
    expect(hours(work, '1999-12-27 08:00', '2000-01-03 08:00')).toBe(40);
  });

  it('counts on a six-day, ten-hour calendar and on a 24-hour one', () => {
    // Wed 25 from 17:00 (1 h), Thu 26 07:00 to 12:00 (5 h), 13:00 to 15:00 (2 h).
    expect(add(createWorkCalendar(sixDay), '2026-03-25 17:00', 8)).toEqual(at('2026-03-26 15:00'));
    expect(hours(createWorkCalendar(sixDay), '2026-03-21 07:00', '2026-03-23 07:00')).toBe(10);
    expect(add(createWorkCalendar(roundTheClock), '2026-03-27 17:00', 40)).toEqual(at('2026-03-29 09:00'));
    expect(hours(createWorkCalendar(roundTheClock), '2026-03-27 17:00', '2026-03-30 17:00')).toBe(72);
  });

  it('applies the exceptions of the base calendar where the calendar has none of its own', () => {
    const inherited = createWorkCalendar(backfill, standard);
    const alone = createWorkCalendar(backfill);
    // Thu 2 April (8 h), Good Friday from the base, Mon 6 (8 h).
    expect(hours(inherited, '2026-04-02 08:00', '2026-04-07 08:00')).toBe(16);
    expect(hours(alone, '2026-04-02 08:00', '2026-04-07 08:00')).toBe(24);
    // The base's worked Saturday morning comes along too.
    expect(hours(inherited, '2026-03-28 00:00', '2026-03-29 00:00')).toBe(4);
    // Its own exception: Friday 20 March, morning only.
    expect(hours(inherited, '2026-03-20 00:00', '2026-03-21 00:00')).toBe(4);
  });

  it('answers null when the calendar has no working time left to give', () => {
    const idle: Calendar = { ...standard, week: [[], [], [], [], [], [], []], exceptions: standard.exceptions };
    const calendar = createWorkCalendar(idle);
    // Its only work is the morning of Saturday 28 March.
    expect(add(calendar, '2026-03-16 08:00', 4)).toEqual(at('2026-03-28 12:00'));
    expect(add(calendar, '2026-03-16 08:00', 5)).toBeNull();
    expect(calendar.nextWorkStart(at('2026-03-29 00:00').getTime())).toBeNull();
    expect(hours(calendar, '2026-01-01 00:00', '2027-01-01 00:00')).toBe(4);
  });
});

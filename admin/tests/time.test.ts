import { describe, expect, it } from 'vitest';
import { questions, windows } from '../lib/questions.js';
import { addDays, dateIn, startOfDay, validZone } from '../lib/time.js';

const at = (iso: string) => Date.parse(iso);

describe('the zone that was asked for', () => {
  it.each(['Asia/Kolkata', 'Asia/Calcutta', 'asia/kolkata', 'ASIA/CALCUTTA'])('is India’s under its present name for %s', (zone) => {
    expect(validZone(zone)).toBe('Asia/Kolkata');
  });

  it.each([
    ['utc', 'UTC'],
    ['Zulu', 'UTC'],
    ['PRC', 'Asia/Shanghai'],
    ['europe/paris', 'Europe/Paris'],
    ['Etc/GMT+5', 'Etc/GMT+5'],
  ])('is one name however it was written: %s is %s', (asked, name) => {
    expect(validZone(asked)).toBe(name);
  });

  it.each([null, undefined, 5, '', 'Mars/Olympus', '+05:30', '../../etc/passwd', 'Asia/Kolkata<script>', `A${'a'.repeat(100)}`])(
    'goes by the owner’s for %s',
    (asked) => {
      expect(validZone(asked)).toBe('Asia/Kolkata');
    },
  );
});

describe('a day in a zone', () => {
  it.each([
    ['2026-12-29', 'Asia/Kolkata', '2026-12-28T18:30:00.000Z'],
    ['2026-12-29', 'Asia/Kathmandu', '2026-12-28T18:15:00.000Z'],
    ['2026-12-29', 'UTC', '2026-12-29T00:00:00.000Z'],
    ['2026-12-29', 'Pacific/Kiritimati', '2026-12-28T10:00:00.000Z'],
    ['2026-12-29', 'Pacific/Pago_Pago', '2026-12-29T11:00:00.000Z'],
    // The clocks of New York go forward on 8 March: the day after starts an hour earlier by UTC.
    ['2026-03-08', 'America/New_York', '2026-03-08T05:00:00.000Z'],
    ['2026-03-09', 'America/New_York', '2026-03-09T04:00:00.000Z'],
    // In Havana they go forward at midnight, so that 8 March starts at one o’clock.
    ['2026-03-08', 'America/Havana', '2026-03-08T05:00:00.000Z'],
  ])('%s starts in %s at %s', (date, zone, start) => {
    expect(new Date(startOfDay(date, zone)).toISOString()).toBe(start);
    expect(dateIn(startOfDay(date, zone), zone)).toBe(date);
    expect(dateIn(startOfDay(date, zone) - 60_000, zone)).toBe(addDays(date, -1));
  });

  it('counts dates across months and years', () => {
    expect(addDays('2026-12-29', 4)).toBe('2027-01-02');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('the stretches that are asked about', () => {
  // 04:00 on the 29th in India.
  const now = at('2026-12-28T22:30:00.000Z');
  const w = windows(now, 'Asia/Kolkata');

  it('are the viewer’s days, today’s as far as it has gone', () => {
    expect(w.today).toEqual({ start: at('2026-12-28T18:30:00.000Z'), end: now });
    expect(w.week).toEqual({ start: at('2026-12-22T18:30:00.000Z'), end: now });
    expect(w.month).toEqual({ start: at('2026-11-29T18:30:00.000Z'), end: now });
  });

  it('are compared with a stretch before them that is as long', () => {
    expect(w.yesterday).toEqual({ start: at('2026-12-27T18:30:00.000Z'), end: at('2026-12-27T22:30:00.000Z') });
    expect(w.weekBefore).toEqual({ start: at('2026-12-15T18:30:00.000Z'), end: at('2026-12-21T22:30:00.000Z') });
  });

  it('are never empty, not even as a day begins', () => {
    const midnight = windows(at('2026-12-28T18:30:00.000Z'), 'Asia/Kolkata');
    expect(midnight.yesterday.end - midnight.yesterday.start).toBe(60_000);
  });

  it('are whole seconds, which is all the API takes', () => {
    for (const body of Object.values(questions('all', windows(at('2026-12-28T22:30:41.618Z'), 'Asia/Kolkata')))) {
      expect(body.timeRange.start).toMatch(/\.000Z$/);
      expect(body.timeRange.end).toMatch(/\.000Z$/);
    }
  });

  it('give the charts 30 days, 24 hours and 60 minutes, the last of each still going', () => {
    const { days, hours, minutes } = w.columns;
    expect([days.length, hours.length, minutes.length]).toEqual([30, 24, 60]);
    expect(new Date(days[0]).toISOString()).toBe('2026-11-29T18:30:00.000Z');
    expect(new Date(days[29]).toISOString()).toBe('2026-12-28T18:30:00.000Z');
    expect(new Date(hours[23]).toISOString()).toBe('2026-12-28T22:00:00.000Z');
    expect(new Date(minutes[0]).toISOString()).toBe('2026-12-28T21:31:00.000Z');
    expect(new Date(minutes[59]).toISOString()).toBe('2026-12-28T22:30:00.000Z');
  });

  it('start within the 31 days that the host hands out', () => {
    for (const zone of ['Pacific/Kiritimati', 'Asia/Kolkata', 'Pacific/Pago_Pago']) {
      for (const body of Object.values(questions('all', windows(now, zone)))) {
        expect(now - Date.parse(body.timeRange.start)).toBeLessThan(31 * 86_400_000);
      }
    }
  });
});

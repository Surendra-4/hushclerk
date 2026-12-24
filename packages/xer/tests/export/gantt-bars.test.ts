import { describe, expect, it } from 'vitest';
import { NARROWEST_BAR, activityMarks } from '../../src/export/pdf/gantt-bars';
import type { Activity } from '../../src/index';
import { towerUpdate1 } from '../compare/support/tower-schedule';
import { readDraft, rowWhere } from '../compare/support/xer-draft';

const project = readDraft(towerUpdate1()).projects[0];

function activity(activityId: string): Activity {
  const found = project.activities.find((candidate) => candidate.activityId === activityId);
  if (found === undefined) throw new Error(`No activity ${activityId}`);
  return found;
}

/** A chart in which a day is one point wide and 1 January 2026 is at 0. */
function days(time: number): number {
  return (time - Date.UTC(2026, 0, 1)) / 86_400_000;
}

function day(month: number, date: number, hour: number): number {
  return days(Date.UTC(2026, month - 1, date, hour));
}

describe('activityMarks', () => {
  it('draws a completed activity as work done from its actual start to its actual finish', () => {
    expect(activityMarks(activity('A1010'), project.dataDate, days)).toEqual([
      { kind: 'bar', role: 'actual', x: day(1, 5, 8), width: day(1, 30, 17) - day(1, 5, 8) },
    ]);
  });

  it('splits an activity in progress at the data date, with critical work to do in the critical colour', () => {
    expect(activityMarks(activity('A1020'), project.dataDate, days)).toEqual([
      { kind: 'bar', role: 'actual', x: day(2, 2, 8), width: day(3, 2, 8) - day(2, 2, 8) },
      { kind: 'bar', role: 'critical', x: day(3, 2, 8), width: day(3, 13, 17) - day(3, 2, 8) },
    ]);
  });

  it('starts the work to do where the remaining work begins, after the data date', () => {
    const draft = towerUpdate1();
    Object.assign(rowWhere(draft, 'TASK', 'task_code', 'A1020'), { restart_date: '2026-03-09 08:00', total_float_hr_cnt: 40 });
    const later = readDraft(draft).projects[0];
    const resumed = later.activities.find((candidate) => candidate.activityId === 'A1020');
    if (resumed === undefined) throw new Error('No activity A1020');
    expect(activityMarks(resumed, later.dataDate, days)).toEqual([
      { kind: 'bar', role: 'actual', x: day(2, 2, 8), width: day(3, 2, 8) - day(2, 2, 8) },
      { kind: 'bar', role: 'remaining', x: day(3, 9, 8), width: day(3, 13, 17) - day(3, 9, 8) },
    ]);
  });

  it('draws an activity that has not started as work to do', () => {
    expect(activityMarks(activity('A1050'), project.dataDate, days)).toEqual([
      { kind: 'bar', role: 'remaining', x: day(3, 18, 7), width: day(3, 21, 17) - day(3, 18, 7) },
    ]);
    expect(activityMarks(activity('A1030'), project.dataDate, days)).toEqual([
      { kind: 'bar', role: 'critical', x: day(3, 16, 8), width: day(3, 27, 17) - day(3, 16, 8) },
    ]);
  });

  it('draws a start milestone at its start and a finish milestone at its finish', () => {
    expect(activityMarks(activity('A1000'), project.dataDate, days)).toEqual([
      { kind: 'milestone', x: day(1, 5, 8), critical: false },
    ]);
    expect(activityMarks(activity('A1060'), project.dataDate, days)).toEqual([
      { kind: 'milestone', x: day(4, 13, 17), critical: true },
    ]);
  });

  it('never draws a bar narrower than the narrowest that shows', () => {
    const marks = activityMarks(activity('A1050'), project.dataDate, (time) => days(time) / 1000);
    expect(marks).toEqual([{ kind: 'bar', role: 'remaining', x: day(3, 18, 7) / 1000, width: NARROWEST_BAR }]);
  });

  it('draws nothing for an activity without dates', () => {
    const dateless: Activity = { ...activity('A1050'), start: null, finish: null };
    expect(activityMarks(dateless, project.dataDate, days)).toEqual([]);
  });
});

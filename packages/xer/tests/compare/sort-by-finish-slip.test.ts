import { describe, expect, it } from 'vitest';
import { compareSchedules, sortByFinishSlip } from '../../src/index';
import { towerUpdate1, towerUpdate2 } from './support/tower-schedule';
import { readDraft, rowWhere, type XerDraft } from './support/xer-draft';

function moveFinish(draft: XerDraft, activityId: string, finish: string): void {
  Object.assign(rowWhere(draft, 'TASK', 'task_code', activityId), { early_end_date: finish, reend_date: finish });
}

describe('sortByFinishSlip', () => {
  it('lists what slipped most first, in calendar days unless working days are asked for', () => {
    const { changed } = compareSchedules(readDraft(towerUpdate1()), readDraft(towerUpdate2())).activities;
    const slips = (unit: 'calendarDays' | 'workingDays'): [string, number | null | undefined][] =>
      sortByFinishSlip(changed, unit).map((entry) => [entry.activityId, entry.changes.finish?.slip?.[unit]]);

    expect(slips('calendarDays')).toEqual([
      ['A1030', 17],
      ['A1050', 17],
      ['A1040', 14],
      ['A1060', 14],
      ['A1020', 4],
    ]);
    expect(slips('workingDays')).toEqual([
      ['A1050', 17],
      ['A1040', 14],
      ['A1030', 10],
      ['A1060', 10],
      ['A1020', 2],
    ]);
    expect(changed.map((entry) => entry.activityId)).toEqual(['A1020', 'A1030', 'A1040', 'A1050', 'A1060']);
  });

  it('puts an unmoved finish between the later and the earlier ones, and an uncountable one last', () => {
    const later = towerUpdate1();
    moveFinish(later, 'A1030', '2026-04-01 17:00');
    moveFinish(later, 'A1040', '2026-04-09 17:00');
    rowWhere(later, 'TASK', 'task_code', 'A1010').task_name = 'Bulk excavation';
    Object.assign(rowWhere(later, 'TASK', 'task_code', 'A1060'), {
      early_start_date: '',
      early_end_date: '',
      restart_date: '',
      reend_date: '',
      target_start_date: '',
      target_end_date: '',
    });

    const { changed } = compareSchedules(readDraft(towerUpdate1()), readDraft(later)).activities;
    expect(sortByFinishSlip(changed).map((entry) => entry.activityId)).toEqual(['A1030', 'A1010', 'A1040', 'A1060']);
  });
});

import { describe, expect, it } from 'vitest';
import { compareSchedules } from '../../src/index';
import { at, fixtureBytes, readFixture } from '../support';
import { parseDraft, readDraft, removeRows, renumber, rowWhere, type XerDraft } from './support/xer-draft';

/**
 * tests/fixtures/synthetic.xer, the reader's hand-written file, compared with second versions of
 * itself. It holds three projects (DEPOT and ANNEX exported, SUPPLY external) in Windows-1252,
 * with a 24-hour calendar, a six-day calendar of 10 hours a day, and a project calendar that
 * inherits a holiday on Friday 3 April 2026 from its base.
 */
function secondVersion(edit: (draft: XerDraft) => void): XerDraft {
  const draft = parseDraft(fixtureBytes());
  edit(draft);
  return draft;
}

function moveFinish(draft: XerDraft, activityId: string, finish: string): void {
  Object.assign(rowWhere(draft, 'TASK', 'task_code', activityId), { early_end_date: finish, reend_date: finish });
}

describe('compareSchedules on the reader fixture', () => {
  it('finds nothing in a second export in another encoding and with other row keys', () => {
    const later = readDraft(secondVersion((draft) => renumber(draft, 40_000)));
    expect(later.encoding).toBe('utf-8');
    const comparison = compareSchedules(readFixture(), later);

    expect(comparison.earlier).toMatchObject({ uid: 100, projectId: 'DEPOT', activityCount: 13, relationshipCount: 16 });
    expect(comparison.later).toMatchObject({ uid: 40_100, projectId: 'DEPOT', activityCount: 13, relationshipCount: 16 });
    expect(comparison.activities).toEqual({ added: [], deleted: [], changed: [] });
    expect(comparison.relationships).toEqual({ added: [], removed: [], changed: [] });
    expect(comparison.counts).toMatchObject({ activitiesUnchanged: 13, relationshipsUnchanged: 16 });
  });

  it('compares the second project when asked, with its predecessor in the first named by project', () => {
    const earlier = readFixture();
    const later = readDraft(
      secondVersion((draft) => {
        rowWhere(draft, 'TASKPRED', 'task_pred_id', 9016).lag_hr_cnt = 10;
      }),
    );
    const comparison = compareSchedules(earlier, later, { earlierProject: earlier.projects[1], laterProject: later.projects[1] });
    expect(comparison.later).toMatchObject({ projectId: 'ANNEX', activityCount: 4 });
    // B1000 is on the six-day calendar, but lag is in days of the predecessor's, which has 8 hours.
    expect(comparison.relationships.changed).toEqual([
      {
        predecessorId: 'A1090',
        successorId: 'B1000',
        predecessorProjectId: 'DEPOT',
        before: { type: 'FS', lagHours: 0, lagDays: 0 },
        after: { type: 'FS', lagHours: 10, lagDays: 1.25 },
      },
    ]);
  });

  describe('with dates moved, logic changed, an activity deleted and one added', () => {
    const later = readDraft(
      secondVersion((draft) => {
        moveFinish(draft, 'A1040', '2026-04-01 17:00');
        moveFinish(draft, 'A1050', '2026-03-30 18:00');
        moveFinish(draft, 'A1080', '2026-04-09 16:00');
        Object.assign(rowWhere(draft, 'TASK', 'task_code', 'A1080'), {
          early_start_date: '2026-04-06 08:00',
          restart_date: '2026-04-06 08:00',
        });
        rowWhere(draft, 'TASKPRED', 'task_pred_id', 9004).lag_hr_cnt = 24;
        rowWhere(draft, 'TASKPRED', 'task_pred_id', 9021).pred_type = 'PR_SS';
        const pumping = rowWhere(draft, 'TASK', 'task_code', 'A1120');
        removeRows(draft, 'TASKPRED', 'task_id', pumping.task_id);
        removeRows(draft, 'TASKPRED', 'pred_task_id', pumping.task_id);
        removeRows(draft, 'TASK', 'task_code', 'A1120');
        draft.tables.TASK.push({ ...rowWhere(draft, 'TASK', 'task_code', 'A1060'), task_id: 599, task_code: 'A1065' });
      }),
    );
    const comparison = compareSchedules(readFixture(), later);

    it('counts days on a 24-hour calendar, a six-day calendar and a calendar with an inherited holiday', () => {
      expect(comparison.activities.changed.map((entry) => [entry.activityId, entry.changes])).toEqual([
        // Round the clock, a day is 24 hours.
        [
          'A1040',
          {
            finish: {
              before: at('2026-03-30 17:00'),
              after: at('2026-04-01 17:00'),
              slip: { calendarDays: 2, workingDays: 2 },
            },
          },
        ],
        // Wednesday 17:00 to Monday 18:00, Monday to Saturday 07:00-12:00 and 13:00-18:00:
        // 1 + 10 + 10 + 10 + 0 + 10 hours, at 10 hours a day.
        [
          'A1050',
          {
            finish: {
              before: at('2026-03-25 17:00'),
              after: at('2026-03-30 18:00'),
              slip: { calendarDays: 5, workingDays: 4.1 },
            },
          },
        ],
        // Tuesday 31 March to Monday 6 April: three days of work, then the holiday of the
        // base calendar and a weekend. Tuesday 7 to Thursday 9 April: two days.
        [
          'A1080',
          {
            start: {
              before: at('2026-03-31 08:00'),
              after: at('2026-04-06 08:00'),
              slip: { calendarDays: 6, workingDays: 3 },
            },
            finish: {
              before: at('2026-04-07 16:00'),
              after: at('2026-04-09 16:00'),
              slip: { calendarDays: 2, workingDays: 2 },
            },
          },
        ],
      ]);
    });

    it('lists the activity added and the one deleted', () => {
      expect(comparison.activities.added.map((activity) => activity.activityId)).toEqual(['A1065']);
      expect(comparison.activities.deleted).toEqual([
        { uid: 513, activityId: 'A1120', name: 'Pompage', start: at('2026-03-24 08:00'), finish: at('2026-03-25 17:00') },
      ]);
    });

    it('reports the logic changes, a predecessor in an external project among them', () => {
      expect(comparison.relationships).toEqual({
        added: [],
        removed: [
          { predecessorId: 'A1010', successorId: 'A1120', predecessorProjectId: null, type: 'FS', lagHours: 80, lagDays: 10 },
          { predecessorId: 'A1120', successorId: 'A1060', predecessorProjectId: null, type: 'FS', lagHours: -16, lagDays: -2 },
        ],
        changed: [
          {
            predecessorId: 'A1030',
            successorId: 'A1040',
            predecessorProjectId: null,
            before: { type: 'FS', lagHours: 16, lagDays: 2 },
            after: { type: 'FS', lagHours: 24, lagDays: 3 },
          },
          {
            predecessorId: 'S1000',
            successorId: 'A1050',
            predecessorProjectId: 'SUPPLY',
            before: { type: 'FS', lagHours: 0, lagDays: 0 },
            after: { type: 'SS', lagHours: 0, lagDays: 0 },
          },
        ],
      });
    });

    it('measures the slip of the project on its default calendar', () => {
      expect(comparison.earlier.finish).toEqual(at('2026-04-07 16:00'));
      expect(comparison.later.finish).toEqual(at('2026-04-09 16:00'));
      expect(comparison.finishSlip).toEqual({ calendarDays: 2, workingDays: 2 });
      expect(comparison.counts).toMatchObject({
        activitiesAdded: 1,
        activitiesDeleted: 1,
        activitiesChanged: 3,
        activitiesUnchanged: 9,
        relationshipsRemoved: 2,
        relationshipsChanged: 2,
        relationshipsUnchanged: 12,
      });
    });
  });
});

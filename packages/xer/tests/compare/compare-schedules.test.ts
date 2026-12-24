import { describe, expect, it } from 'vitest';
import { compareSchedules } from '../../src/index';
import type { ChangedActivity, ScheduleComparison } from '../../src/index';
import { towerUpdate1, towerUpdate2 } from './support/tower-schedule';
import { readDraft, removeRows, renumber, rowWhere, type XerDraft } from './support/xer-draft';

/** A model date from "2026-03-13 17:00". */
function at(text: string): Date {
  return new Date(`${text.replace(' ', 'T')}:00Z`);
}

function changed(comparison: ScheduleComparison, activityId: string): ChangedActivity {
  const entry = comparison.activities.changed.find((candidate) => candidate.activityId === activityId);
  if (entry === undefined) throw new Error(`${activityId} is not among the changed activities`);
  return entry;
}

/** Update 1 against a copy of itself with `edit` applied. */
function compareEdited(edit: (draft: XerDraft) => void): ScheduleComparison {
  const later = towerUpdate1();
  edit(later);
  return compareSchedules(readDraft(towerUpdate1()), readDraft(later));
}

describe('compareSchedules on two versions of a schedule', () => {
  const comparison = compareSchedules(readDraft(towerUpdate1()), readDraft(towerUpdate2()));

  it('reports the fields that were edited and no others', () => {
    expect(comparison.activities.changed.map((entry) => [entry.activityId, Object.keys(entry.changes).sort()])).toEqual([
      ['A1020', ['critical', 'finish', 'percentComplete', 'remainingDuration', 'status', 'totalFloat']],
      ['A1030', ['finish', 'start', 'totalFloat']],
      ['A1040', ['calendar', 'finish', 'originalDuration', 'remainingDuration', 'start']],
      ['A1050', ['critical', 'finish', 'originalDuration', 'remainingDuration', 'start', 'totalFloat', 'wbs']],
      ['A1060', ['finish', 'name', 'primaryConstraint', 'start', 'type']],
    ]);
  });

  it('matches by Activity ID across files whose row keys all differ', () => {
    expect(changed(comparison, 'A1020')).toMatchObject({
      name: 'Foundations',
      earlierUid: 2020,
      laterUid: 7020,
    });
  });

  it('counts a forecast finish that became a later actual finish in calendar and working days', () => {
    expect(changed(comparison, 'A1020').changes).toEqual({
      finish: {
        before: at('2026-03-13 17:00'),
        after: at('2026-03-17 17:00'),
        slip: { calendarDays: 4, workingDays: 2 },
      },
      remainingDuration: { before: { hours: 80, days: 10 }, after: { hours: 0, days: 0 } },
      totalFloat: { before: { hours: 0, days: 0 }, after: null },
      percentComplete: { before: 60, after: 100 },
      status: { before: 'inProgress', after: 'completed' },
      critical: { before: true, after: false },
    });
  });

  it('leaves a holiday out of the working days and keeps it in the calendar days', () => {
    expect(changed(comparison, 'A1030').changes).toEqual({
      start: {
        before: at('2026-03-16 08:00'),
        after: at('2026-03-30 08:00'),
        slip: { calendarDays: 14, workingDays: 10 },
      },
      // 27 March to 13 April is 17 days: two weekends, Friday 3 April off, and 10 days of work.
      finish: {
        before: at('2026-03-27 17:00'),
        after: at('2026-04-13 17:00'),
        slip: { calendarDays: 17, workingDays: 10 },
      },
      totalFloat: { before: { hours: 0, days: 0 }, after: { hours: -80, days: -10 } },
    });
  });

  it('counts working days on the calendar the activity has in the later version', () => {
    const { changes } = changed(comparison, 'A1040');
    expect(changes.calendar).toEqual({ before: 'Standard 5 Day', after: '7 Day' });
    // On the 7 Day calendar every one of the 15 and 14 days is a working day.
    expect(changes.start?.slip).toEqual({ calendarDays: 15, workingDays: 15 });
    expect(changes.finish?.slip).toEqual({ calendarDays: 14, workingDays: 14 });
  });

  it('reports a duration whose hours stayed and whose days changed with the calendar', () => {
    const { changes } = changed(comparison, 'A1040');
    expect(changes.originalDuration).toEqual({ before: { hours: 80, days: 10 }, after: { hours: 80, days: 8 } });
    expect(changes.remainingDuration).toEqual({ before: { hours: 80, days: 10 }, after: { hours: 80, days: 8 } });
  });

  it('reports durations, float, a move in the WBS and an activity that became critical', () => {
    const { changes } = changed(comparison, 'A1050');
    expect(changes.start?.slip).toEqual({ calendarDays: 15, workingDays: 15 });
    expect(changes.finish?.slip).toEqual({ calendarDays: 17, workingDays: 17 });
    expect(changes.originalDuration).toEqual({ before: { hours: 40, days: 4 }, after: { hours: 60, days: 6 } });
    expect(changes.remainingDuration).toEqual({ before: { hours: 40, days: 4 }, after: { hours: 60, days: 6 } });
    expect(changes.totalFloat).toEqual({ before: { hours: 50, days: 5 }, after: { hours: 0, days: 0 } });
    expect(changes.wbs).toEqual({ before: 'TOWER-U1.SUP', after: 'TOWER-U2.SUP.L1' });
    expect(changes.critical).toEqual({ before: false, after: true });
  });

  it('reports a new name, type and constraint', () => {
    const { changes } = changed(comparison, 'A1060');
    expect(changes.name).toEqual({ before: 'Level 1 inspection', after: 'Level 1 inspection and sign-off' });
    expect(changes.type).toEqual({ before: 'finishMilestone', after: 'startMilestone' });
    expect(changes.primaryConstraint).toEqual({
      before: null,
      after: { type: 'finishOnOrBefore', date: at('2026-05-15 17:00') },
    });
    expect(changes.finish?.slip).toEqual({ calendarDays: 14, workingDays: 10 });
  });

  it('does not report the WBS of activities whose project was only renamed', () => {
    expect(comparison.counts.fields.wbs).toBe(1);
  });

  it('lists the activities added and deleted', () => {
    expect(comparison.activities.added).toEqual([
      { uid: 7080, activityId: 'A1080', name: 'Facade mock-up', start: at('2026-04-14 08:00'), finish: at('2026-04-20 17:00') },
    ]);
    expect(comparison.activities.deleted).toEqual([
      { uid: 2070, activityId: 'A1070', name: 'Site management', start: at('2026-01-05 08:00'), finish: at('2026-04-13 17:00') },
    ]);
  });

  it('reports logic added, removed and changed in type or lag, by Activity ID', () => {
    expect(comparison.relationships.added).toEqual([
      { predecessorId: 'A1030', successorId: 'A1080', predecessorProjectId: null, type: 'FS', lagHours: 0, lagDays: 0 },
    ]);
    expect(comparison.relationships.removed).toEqual([
      { predecessorId: 'A1000', successorId: 'A1070', predecessorProjectId: null, type: 'SS', lagHours: 0, lagDays: 0 },
      { predecessorId: 'A1040', successorId: 'A1060', predecessorProjectId: null, type: 'FS', lagHours: 0, lagDays: 0 },
      { predecessorId: 'A1060', successorId: 'A1070', predecessorProjectId: null, type: 'FF', lagHours: 0, lagDays: 0 },
    ]);
    expect(comparison.relationships.changed).toEqual([
      {
        predecessorId: 'A1030',
        successorId: 'A1050',
        predecessorProjectId: null,
        before: { type: 'SS', lagHours: 16, lagDays: 2 },
        after: { type: 'SS', lagHours: 24, lagDays: 3 },
      },
      {
        predecessorId: 'A1050',
        successorId: 'A1060',
        predecessorProjectId: null,
        before: { type: 'FF', lagHours: 0, lagDays: 0 },
        after: { type: 'FS', lagHours: 0, lagDays: 0 },
      },
    ]);
  });

  it('describes the project in both versions and how far it moved', () => {
    expect(comparison.earlier).toEqual({
      uid: 100,
      projectId: 'TOWER-U1',
      name: 'Tower Project',
      dataDate: at('2026-03-02 08:00'),
      finish: at('2026-04-13 17:00'),
      activityCount: 8,
      notStarted: 4,
      inProgress: 2,
      completed: 2,
      criticalCount: 4,
      relationshipCount: 9,
    });
    expect(comparison.later).toEqual({
      uid: 5100,
      projectId: 'TOWER-U2',
      name: 'Tower Project',
      dataDate: at('2026-03-30 08:00'),
      finish: at('2026-04-27 17:00'),
      activityCount: 8,
      notStarted: 5,
      inProgress: 0,
      completed: 3,
      criticalCount: 4,
      relationshipCount: 7,
    });
    expect(comparison.dataDateMoved).toEqual({ calendarDays: 28, workingDays: 20 });
    expect(comparison.finishSlip).toEqual({ calendarDays: 14, workingDays: 10 });
    expect(comparison.workingDaysApproximate).toBe(false);
  });

  it('counts each kind of change', () => {
    expect(comparison.counts).toEqual({
      activitiesAdded: 1,
      activitiesDeleted: 1,
      activitiesChanged: 5,
      activitiesUnchanged: 2,
      fields: {
        start: 4,
        finish: 5,
        originalDuration: 2,
        remainingDuration: 3,
        totalFloat: 3,
        percentComplete: 1,
        status: 1,
        calendar: 1,
        primaryConstraint: 1,
        secondaryConstraint: 0,
        name: 1,
        wbs: 1,
        type: 1,
        critical: 2,
      },
      becameCritical: 1,
      noLongerCritical: 1,
      finishLater: 5,
      finishEarlier: 0,
      relationshipsAdded: 1,
      relationshipsRemoved: 3,
      relationshipsChanged: 2,
      relationshipsUnchanged: 4,
    });
  });

  it('is plain data that survives a structured clone', () => {
    expect(structuredClone(comparison)).toEqual(comparison);
  });
});

describe('compareSchedules on single edits', () => {
  it('finds nothing between a schedule and a second export of it with other row keys', () => {
    const comparison = compareEdited((draft) => renumber(draft, 900));
    expect(comparison.activities).toEqual({ added: [], deleted: [], changed: [] });
    expect(comparison.relationships).toEqual({ added: [], removed: [], changed: [] });
    expect(comparison.counts.activitiesUnchanged).toBe(8);
    expect(comparison.counts.relationshipsUnchanged).toBe(9);
    expect(comparison.dataDateMoved).toEqual({ calendarDays: 0, workingDays: 0 });
    expect(comparison.finishSlip).toEqual({ calendarDays: 0, workingDays: 0 });
  });

  it('reports a start that moved within the same day as a change of no calendar days', () => {
    const comparison = compareEdited((draft) => {
      Object.assign(rowWhere(draft, 'TASK', 'task_code', 'A1030'), {
        early_start_date: '2026-03-16 13:00',
        restart_date: '2026-03-16 13:00',
      });
    });
    expect(comparison.activities.changed).toHaveLength(1);
    expect(changed(comparison, 'A1030').changes).toEqual({
      start: {
        before: at('2026-03-16 08:00'),
        after: at('2026-03-16 13:00'),
        slip: { calendarDays: 0, workingDays: 0.5 },
      },
    });
  });

  it('counts a date that moved earlier as a negative slip', () => {
    const comparison = compareEdited((draft) => {
      Object.assign(rowWhere(draft, 'TASK', 'task_code', 'A1040'), {
        early_end_date: '2026-04-08 17:00',
        reend_date: '2026-04-08 17:00',
      });
    });
    expect(changed(comparison, 'A1040').changes).toEqual({
      finish: {
        before: at('2026-04-13 17:00'),
        after: at('2026-04-08 17:00'),
        slip: { calendarDays: -5, workingDays: -3 },
      },
    });
    expect(comparison.counts).toMatchObject({ finishLater: 0, finishEarlier: 1 });
  });

  it('gives no slip for a date that only one version has', () => {
    const comparison = compareEdited((draft) => {
      Object.assign(rowWhere(draft, 'TASK', 'task_code', 'A1060'), {
        early_start_date: '',
        early_end_date: '',
        restart_date: '',
        reend_date: '',
        target_start_date: '',
        target_end_date: '',
      });
    });
    expect(changed(comparison, 'A1060').changes.finish).toEqual({
      before: at('2026-04-13 17:00'),
      after: null,
      slip: null,
    });
  });

  it('reports a secondary constraint and a constraint whose date alone moved', () => {
    const constrain = (draft: XerDraft, date: string): void => {
      Object.assign(rowWhere(draft, 'TASK', 'task_code', 'A1040'), {
        cstr_type: 'CS_MSOA',
        cstr_date: date,
        cstr_type2: 'CS_MEOB',
        cstr_date2: '2026-04-30 17:00',
      });
    };
    const earlier = towerUpdate1();
    constrain(earlier, '2026-03-30 08:00');
    const later = towerUpdate1();
    constrain(later, '2026-04-01 08:00');
    rowWhere(later, 'TASK', 'task_code', 'A1040').cstr_type2 = '';

    const comparison = compareSchedules(readDraft(earlier), readDraft(later));
    expect(changed(comparison, 'A1040').changes).toEqual({
      primaryConstraint: {
        before: { type: 'startOnOrAfter', date: at('2026-03-30 08:00') },
        after: { type: 'startOnOrAfter', date: at('2026-04-01 08:00') },
      },
      secondaryConstraint: { before: { type: 'finishOnOrBefore', date: at('2026-04-30 17:00') }, after: null },
    });
  });

  it('counts no working days for an activity whose calendar the later file lacks', () => {
    const comparison = compareEdited((draft) => {
      removeRows(draft, 'CALENDAR', 'clndr_id', 2);
      Object.assign(rowWhere(draft, 'TASK', 'task_code', 'A1050'), {
        early_end_date: '2026-03-23 17:00',
        reend_date: '2026-03-23 17:00',
      });
    });
    const { changes } = changed(comparison, 'A1050');
    expect(changes.calendar).toEqual({ before: '7 Day', after: null });
    expect(changes.finish?.slip).toEqual({ calendarDays: 2, workingDays: null });
  });

  it('says that working days are estimates when a calendar of the later file could not be read', () => {
    const comparison = compareEdited((draft) => {
      rowWhere(draft, 'CALENDAR', 'clndr_id', 2).clndr_data = 'not calendar data';
    });
    expect(comparison.workingDaysApproximate).toBe(true);
  });

  it('pairs repeated Activity IDs in order instead of dropping them', () => {
    const repeat = (draft: XerDraft, name: string): void => {
      draft.tables.TASK.push({ ...rowWhere(draft, 'TASK', 'task_code', 'A1010'), task_id: 2011, task_name: name });
    };
    const earlier = towerUpdate1();
    repeat(earlier, 'Excavation, second entry');
    const later = towerUpdate1();
    repeat(later, 'Excavation, second entry renamed');

    const comparison = compareSchedules(readDraft(earlier), readDraft(later));
    expect(comparison.activities.changed).toEqual([
      {
        activityId: 'A1010',
        name: 'Excavation, second entry renamed',
        earlierUid: 2011,
        laterUid: 2011,
        changes: { name: { before: 'Excavation, second entry', after: 'Excavation, second entry renamed' } },
      },
    ]);
    expect(comparison.counts.activitiesUnchanged).toBe(8);
  });
});

describe('compareSchedules on relationships', () => {
  it('reports a second relationship between two activities as added, not as a change', () => {
    const comparison = compareEdited((draft) => {
      draft.tables.TASKPRED.push({ ...rowWhere(draft, 'TASKPRED', 'task_pred_id', 3005), task_pred_id: 3011, pred_type: 'PR_FF', lag_hr_cnt: 8 });
    });
    expect(comparison.relationships).toEqual({
      added: [{ predecessorId: 'A1030', successorId: 'A1050', predecessorProjectId: null, type: 'FF', lagHours: 8, lagDays: 1 }],
      removed: [],
      changed: [],
    });
  });

  it('reports a lead as a negative lag', () => {
    const comparison = compareEdited((draft) => {
      rowWhere(draft, 'TASKPRED', 'task_pred_id', 3004).lag_hr_cnt = -16;
    });
    expect(comparison.relationships.changed).toEqual([
      {
        predecessorId: 'A1030',
        successorId: 'A1040',
        predecessorProjectId: null,
        before: { type: 'FS', lagHours: 0, lagDays: 0 },
        after: { type: 'FS', lagHours: -16, lagDays: -2 },
      },
    ]);
  });
});

describe('compareSchedules on files with several projects', () => {
  /** Adds a second project, listed first, with one activity that drives A1030 of the tower. */
  function withDepot(draft: XerDraft): XerDraft {
    draft.tables.PROJECT.unshift({ ...draft.tables.PROJECT[0], proj_id: 200, proj_short_name: 'DEPOT' });
    draft.tables.PROJWBS.push({
      wbs_id: 1500,
      proj_id: 200,
      seq_num: 0,
      proj_node_flag: 'Y',
      wbs_short_name: 'DEPOT',
      wbs_name: 'Depot',
      parent_wbs_id: '',
    });
    draft.tables.TASK.push({
      ...rowWhere(draft, 'TASK', 'task_code', 'A1030'),
      task_id: 2500,
      proj_id: 200,
      wbs_id: 1500,
      task_code: 'D100',
      task_name: 'Deliver formwork',
    });
    draft.tables.TASKPRED.push({
      task_pred_id: 3500,
      task_id: 2030,
      pred_task_id: 2500,
      proj_id: 100,
      pred_proj_id: 200,
      pred_type: 'PR_FS',
      lag_hr_cnt: 0,
    });
    return draft;
  }

  it('compares the projects that share the most Activity IDs and says which they were', () => {
    const earlier = readDraft(towerUpdate1());
    const later = readDraft(withDepot(towerUpdate1()));
    expect(later.projects.map((project) => project.projectId)).toEqual(['DEPOT', 'TOWER-U1']);

    const comparison = compareSchedules(earlier, later);
    expect(comparison.later).toMatchObject({ uid: 100, projectId: 'TOWER-U1' });
    expect(comparison.counts).toMatchObject({ activitiesAdded: 0, activitiesDeleted: 0, activitiesUnchanged: 8 });
  });

  it('names a predecessor in another project by its Project ID', () => {
    const comparison = compareSchedules(readDraft(towerUpdate1()), readDraft(withDepot(towerUpdate1())));
    expect(comparison.relationships.added).toEqual([
      { predecessorId: 'D100', successorId: 'A1030', predecessorProjectId: 'DEPOT', type: 'FS', lagHours: 0, lagDays: 0 },
    ]);
  });

  it('compares the project the caller chooses', () => {
    const earlier = readDraft(towerUpdate1());
    const later = readDraft(withDepot(towerUpdate1()));
    const comparison = compareSchedules(earlier, later, { laterProject: later.projects[0] });
    expect(comparison.later).toMatchObject({ uid: 200, projectId: 'DEPOT', activityCount: 1 });
    expect(comparison.activities.added.map((activity) => activity.activityId)).toEqual(['D100']);
    expect(comparison.activities.deleted).toHaveLength(8);
  });
});

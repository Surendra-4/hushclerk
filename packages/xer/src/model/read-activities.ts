import type { RowReader } from '../parse/table-scanner';
import { percentComplete } from '../schedule/percent-complete';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { ACTIVITY_STATUSES, ACTIVITY_TYPES, CONSTRAINT_TYPES, PERCENT_COMPLETE_TYPES, readCode } from './p6-codes';
import type { Activity, ActivityStatus, Constraint } from './types';

function readConstraint(rows: RowReader, typeColumn: number, dateColumn: number): Constraint | null {
  const type = readCode(rows, typeColumn, CONSTRAINT_TYPES, null);
  return type === null ? null : { type, date: rows.date(dateColumn) };
}

/**
 * Reads TASK rows. Everything a row can say on its own is filled in here; what needs a calendar
 * or the project (durations in days, actual duration, critical) is left at zero or false for
 * `deriveActivityValues`.
 */
export function readActivityRows(rows: RowReader, activities: Activity[], ids: Ids, issues: Issues): void {
  const uidColumn = rows.column('task_id');
  const projectColumn = rows.column('proj_id');
  const wbsColumn = rows.column('wbs_id');
  const calendarColumn = rows.column('clndr_id');
  const idColumn = rows.column('task_code');
  const nameColumn = rows.column('task_name');
  const typeColumn = rows.column('task_type');
  const statusColumn = rows.column('status_code');
  const percentTypeColumn = rows.column('complete_pct_type');
  const physicalPercentColumn = rows.column('phys_complete_pct');
  const plannedStartColumn = rows.column('target_start_date');
  const plannedFinishColumn = rows.column('target_end_date');
  const actualStartColumn = rows.column('act_start_date');
  const actualFinishColumn = rows.column('act_end_date');
  const earlyStartColumn = rows.column('early_start_date');
  const earlyFinishColumn = rows.column('early_end_date');
  const lateStartColumn = rows.column('late_start_date');
  const lateFinishColumn = rows.column('late_end_date');
  const remainingEarlyStartColumn = rows.column('restart_date');
  const remainingEarlyFinishColumn = rows.column('reend_date');
  const remainingLateStartColumn = rows.column('rem_late_start_date');
  const remainingLateFinishColumn = rows.column('rem_late_end_date');
  const expectedFinishColumn = rows.column('expect_end_date');
  const suspendColumn = rows.column('suspend_date');
  const resumeColumn = rows.column('resume_date');
  const externalEarlyStartColumn = rows.column('external_early_start_date');
  const externalLateFinishColumn = rows.column('external_late_end_date');
  const constraintTypeColumn = rows.column('cstr_type');
  const constraintDateColumn = rows.column('cstr_date');
  const constraintType2Column = rows.column('cstr_type2');
  const constraintDate2Column = rows.column('cstr_date2');
  const originalDurationColumn = rows.column('target_drtn_hr_cnt');
  const remainingDurationColumn = rows.column('remain_drtn_hr_cnt');
  const totalFloatColumn = rows.column('total_float_hr_cnt');
  const freeFloatColumn = rows.column('free_float_hr_cnt');
  const longestPathColumn = rows.column('driving_path_flag');
  const floatPathColumn = rows.column('float_path');
  const floatPathOrderColumn = rows.column('float_path_order');
  const budgetedLaborColumn = rows.column('target_work_qty');
  const actualLaborColumn = rows.column('act_work_qty');
  const remainingLaborColumn = rows.column('remain_work_qty');
  const budgetedNonlaborColumn = rows.column('target_equip_qty');
  const actualNonlaborColumn = rows.column('act_equip_qty');
  const remainingNonlaborColumn = rows.column('remain_equip_qty');

  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'activity');
    const projectUid = ids.read(rows, projectColumn, 'project');
    if (uid === null || projectUid === null) {
      issues.add('bad-rows', 'TASK');
      continue;
    }

    const plannedStart = rows.date(plannedStartColumn);
    const plannedFinish = rows.date(plannedFinishColumn);
    const actualStart = rows.date(actualStartColumn);
    const actualFinish = rows.date(actualFinishColumn);
    const earlyStart = rows.date(earlyStartColumn);
    const earlyFinish = rows.date(earlyFinishColumn);
    const remainingEarlyStart = rows.date(remainingEarlyStartColumn);
    const remainingEarlyFinish = rows.date(remainingEarlyFinishColumn);

    // Files written by other tools may leave the status out; the actual dates say the same thing.
    const statusFromDates: ActivityStatus =
      actualFinish !== null ? 'completed' : actualStart !== null ? 'inProgress' : 'notStarted';
    const status = readCode(rows, statusColumn, ACTIVITY_STATUSES, statusFromDates);
    const percentCompleteType = readCode(rows, percentTypeColumn, PERCENT_COMPLETE_TYPES, 'duration');
    const originalDurationHours = rows.number(originalDurationColumn) ?? 0;
    const remainingDurationHours = rows.number(remainingDurationColumn) ?? 0;
    const actualLaborUnits = rows.number(actualLaborColumn) ?? 0;
    const remainingLaborUnits = rows.number(remainingLaborColumn) ?? 0;
    const actualNonlaborUnits = rows.number(actualNonlaborColumn) ?? 0;
    const remainingNonlaborUnits = rows.number(remainingNonlaborColumn) ?? 0;

    activities.push({
      uid,
      projectUid,
      wbsUid: ids.read(rows, wbsColumn, 'wbs'),
      calendarUid: ids.read(rows, calendarColumn, 'calendar'),
      activityId: rows.text(idColumn),
      name: rows.text(nameColumn),
      type: readCode(rows, typeColumn, ACTIVITY_TYPES, 'task'),
      status,

      start: actualStart ?? remainingEarlyStart ?? earlyStart ?? plannedStart,
      finish: actualFinish ?? remainingEarlyFinish ?? earlyFinish ?? plannedFinish,
      plannedStart,
      plannedFinish,
      actualStart,
      actualFinish,
      earlyStart,
      earlyFinish,
      lateStart: rows.date(lateStartColumn),
      lateFinish: rows.date(lateFinishColumn),
      remainingEarlyStart,
      remainingEarlyFinish,
      remainingLateStart: rows.date(remainingLateStartColumn),
      remainingLateFinish: rows.date(remainingLateFinishColumn),
      expectedFinish: rows.date(expectedFinishColumn),
      suspendDate: rows.date(suspendColumn),
      resumeDate: rows.date(resumeColumn),
      externalEarlyStart: rows.date(externalEarlyStartColumn),
      externalLateFinish: rows.date(externalLateFinishColumn),
      primaryConstraint: readConstraint(rows, constraintTypeColumn, constraintDateColumn),
      secondaryConstraint: readConstraint(rows, constraintType2Column, constraintDate2Column),

      originalDurationHours,
      originalDurationDays: 0,
      remainingDurationHours,
      remainingDurationDays: 0,
      actualDurationHours: 0,
      actualDurationDays: 0,
      atCompletionDurationHours: 0,
      atCompletionDurationDays: 0,
      totalFloatHours: rows.number(totalFloatColumn),
      totalFloatDays: null,
      freeFloatHours: rows.number(freeFloatColumn),
      freeFloatDays: null,

      percentCompleteType,
      percentComplete: percentComplete({
        type: percentCompleteType,
        status,
        physicalPercent: rows.number(physicalPercentColumn) ?? 0,
        originalDurationHours,
        remainingDurationHours,
        actualUnits: actualLaborUnits + actualNonlaborUnits,
        remainingUnits: remainingLaborUnits + remainingNonlaborUnits,
      }),

      critical: false,
      longestPath: rows.flag(longestPathColumn),
      floatPath: rows.integer(floatPathColumn),
      floatPathOrder: rows.integer(floatPathOrderColumn),

      budgetedLaborUnits: rows.number(budgetedLaborColumn) ?? 0,
      actualLaborUnits,
      remainingLaborUnits,
      budgetedNonlaborUnits: rows.number(budgetedNonlaborColumn) ?? 0,
      actualNonlaborUnits,
      remainingNonlaborUnits,
    });
  }
}

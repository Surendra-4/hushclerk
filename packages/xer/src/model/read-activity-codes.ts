import type { RowReader } from '../parse/table-scanner';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { ACTIVITY_CODE_SCOPES, readCode } from './p6-codes';
import type { ActivityCode, ActivityCodeValue } from './types';

export interface ActivityCodeRow {
  code: ActivityCode;
  sequence: number;
}

export interface ActivityCodeValueRow {
  value: ActivityCodeValue;
  codeUid: number;
  sequence: number;
}

/** TASKACTV rows as two parallel lists: the activity, and the code value it has. */
export interface CodeAssignmentRows {
  activityUids: number[];
  valueUids: number[];
}

export function readActivityCodeRows(rows: RowReader, codes: ActivityCodeRow[], ids: Ids, issues: Issues): void {
  const uidColumn = rows.column('actv_code_type_id');
  const nameColumn = rows.column('actv_code_type');
  const scopeColumn = rows.column('actv_code_type_scope');
  const projectColumn = rows.column('proj_id');
  const sequenceColumn = rows.column('seq_num');

  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'activityCode');
    if (uid === null) {
      issues.add('bad-rows', 'ACTVTYPE');
      continue;
    }
    const projectUid = ids.read(rows, projectColumn, 'project');
    codes.push({
      code: {
        uid,
        name: rows.text(nameColumn),
        scope: readCode(rows, scopeColumn, ACTIVITY_CODE_SCOPES, projectUid === null ? 'global' : 'project'),
        projectUid,
        values: [],
        assignments: new Map(),
      },
      sequence: rows.number(sequenceColumn) ?? 0,
    });
  }
}

export function readActivityCodeValueRows(
  rows: RowReader,
  values: ActivityCodeValueRow[],
  ids: Ids,
  issues: Issues,
): void {
  const uidColumn = rows.column('actv_code_id');
  const parentColumn = rows.column('parent_actv_code_id');
  const codeColumn = rows.column('actv_code_type_id');
  const shortNameColumn = rows.column('short_name');
  const descriptionColumn = rows.column('actv_code_name');
  const sequenceColumn = rows.column('seq_num');

  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'activityCodeValue');
    const codeUid = ids.read(rows, codeColumn, 'activityCode');
    if (uid === null || codeUid === null) {
      issues.add('bad-rows', 'ACTVCODE');
      continue;
    }
    values.push({
      value: {
        uid,
        parentUid: ids.read(rows, parentColumn, 'activityCodeValue'),
        code: rows.text(shortNameColumn),
        description: rows.text(descriptionColumn),
      },
      codeUid,
      sequence: rows.number(sequenceColumn) ?? 0,
    });
  }
}

export function readCodeAssignmentRows(
  rows: RowReader,
  assignments: CodeAssignmentRows,
  ids: Ids,
  issues: Issues,
): void {
  const activityColumn = rows.column('task_id');
  const valueColumn = rows.column('actv_code_id');
  while (rows.next()) {
    const activityUid = ids.read(rows, activityColumn, 'activity');
    const valueUid = ids.read(rows, valueColumn, 'activityCodeValue');
    if (activityUid === null || valueUid === null) {
      issues.add('bad-rows', 'TASKACTV');
      continue;
    }
    assignments.activityUids.push(activityUid);
    assignments.valueUids.push(valueUid);
  }
}

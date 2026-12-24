import type { RowReader } from '../parse/table-scanner';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { RESOURCE_TYPES, readCode } from './p6-codes';
import type { Assignment, Resource, ResourceType, Role } from './types';

/** An RSRC row; the unit of measure is named by id until the UMEASURE table is known. */
export interface ResourceRow {
  resource: Resource;
  unitUid: number | null;
}

/** A TASKRSRC row; an assignment that does not say what kind of resource it is takes the resource's kind. */
export interface AssignmentRow {
  assignment: Assignment;
  type: ResourceType | null;
}

export function readResourceRows(rows: RowReader, resources: ResourceRow[], ids: Ids, issues: Issues): void {
  const uidColumn = rows.column('rsrc_id');
  const parentColumn = rows.column('parent_rsrc_id');
  const idColumn = rows.column('rsrc_short_name');
  const nameColumn = rows.column('rsrc_name');
  const typeColumn = rows.column('rsrc_type');
  const calendarColumn = rows.column('clndr_id');
  const unitColumn = rows.column('unit_id');

  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'resource');
    if (uid === null) {
      issues.add('bad-rows', 'RSRC');
      continue;
    }
    resources.push({
      resource: {
        uid,
        parentUid: ids.read(rows, parentColumn, 'resource'),
        resourceId: rows.text(idColumn),
        name: rows.text(nameColumn),
        type: readCode(rows, typeColumn, RESOURCE_TYPES, 'labor'),
        calendarUid: ids.read(rows, calendarColumn, 'calendar'),
        unitOfMeasure: null,
      },
      unitUid: ids.read(rows, unitColumn, 'unit'),
    });
  }
}

/** Reads UMEASURE rows into unit abbreviations (or names, where there is no abbreviation) by uid. */
export function readUnitRows(rows: RowReader, units: Map<number, string>, ids: Ids): void {
  const uidColumn = rows.column('unit_id');
  const abbreviationColumn = rows.column('unit_abbrev');
  const nameColumn = rows.column('unit_name');
  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'unit');
    if (uid !== null) units.set(uid, rows.text(abbreviationColumn) || rows.text(nameColumn));
  }
}

export function readRoleRows(rows: RowReader, roles: Role[], ids: Ids, issues: Issues): void {
  const uidColumn = rows.column('role_id');
  const parentColumn = rows.column('parent_role_id');
  const idColumn = rows.column('role_short_name');
  const nameColumn = rows.column('role_name');
  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'role');
    if (uid === null) {
      issues.add('bad-rows', 'ROLES');
      continue;
    }
    roles.push({
      uid,
      parentUid: ids.read(rows, parentColumn, 'role'),
      roleId: rows.text(idColumn),
      name: rows.text(nameColumn),
    });
  }
}

export function readAssignmentRows(
  rows: RowReader,
  assignments: AssignmentRow[],
  ids: Ids,
  issues: Issues,
): void {
  const uidColumn = rows.column('taskrsrc_id');
  const activityColumn = rows.column('task_id');
  const resourceColumn = rows.column('rsrc_id');
  const roleColumn = rows.column('role_id');
  const typeColumn = rows.column('rsrc_type');
  const budgetedUnitsColumn = rows.column('target_qty');
  const actualRegularUnitsColumn = rows.column('act_reg_qty');
  const actualOvertimeUnitsColumn = rows.column('act_ot_qty');
  const remainingUnitsColumn = rows.column('remain_qty');
  const budgetedCostColumn = rows.column('target_cost');
  const actualRegularCostColumn = rows.column('act_reg_cost');
  const actualOvertimeCostColumn = rows.column('act_ot_cost');
  const remainingCostColumn = rows.column('remain_cost');
  const plannedStartColumn = rows.column('target_start_date');
  const plannedFinishColumn = rows.column('target_end_date');
  const actualStartColumn = rows.column('act_start_date');
  const actualFinishColumn = rows.column('act_end_date');
  const remainingStartColumn = rows.column('restart_date');
  const remainingFinishColumn = rows.column('reend_date');

  while (rows.next()) {
    const activityUid = ids.read(rows, activityColumn, 'activity');
    if (activityUid === null) {
      issues.add('bad-rows', 'TASKRSRC');
      continue;
    }
    const actualUnits = (rows.number(actualRegularUnitsColumn) ?? 0) + (rows.number(actualOvertimeUnitsColumn) ?? 0);
    const remainingUnits = rows.number(remainingUnitsColumn) ?? 0;
    const actualCost = (rows.number(actualRegularCostColumn) ?? 0) + (rows.number(actualOvertimeCostColumn) ?? 0);
    const remainingCost = rows.number(remainingCostColumn) ?? 0;
    assignments.push({
      assignment: {
        uid: ids.read(rows, uidColumn, 'assignment') ?? ids.fresh('assignment'),
        // The project and the kind of resource are settled once the activities and resources are known.
        projectUid: 0,
        activityUid,
        resourceUid: ids.read(rows, resourceColumn, 'resource'),
        roleUid: ids.read(rows, roleColumn, 'role'),
        type: 'labor',
        budgetedUnits: rows.number(budgetedUnitsColumn) ?? 0,
        actualUnits,
        remainingUnits,
        atCompletionUnits: actualUnits + remainingUnits,
        budgetedCost: rows.number(budgetedCostColumn) ?? 0,
        actualCost,
        remainingCost,
        atCompletionCost: actualCost + remainingCost,
        plannedStart: rows.date(plannedStartColumn),
        plannedFinish: rows.date(plannedFinishColumn),
        actualStart: rows.date(actualStartColumn),
        actualFinish: rows.date(actualFinishColumn),
        remainingEarlyStart: rows.date(remainingStartColumn),
        remainingEarlyFinish: rows.date(remainingFinishColumn),
      },
      type: readCode(rows, typeColumn, RESOURCE_TYPES, null),
    });
  }
}

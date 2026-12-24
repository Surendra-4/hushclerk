import type { CellValue, SheetColumn, SheetInput } from '@odt/sheets';
import { sortByFinishSlip } from '../../compare/sort-by-finish-slip';
import type {
  ActivityField,
  ChangedActivity,
  ListedActivity,
  ListedRelationship,
  ScheduleComparison,
} from '../../compare/types';
import type { Constraint } from '../../model/types';
import { ACTIVITY_STATUS_LABELS, ACTIVITY_TYPE_LABELS, CONSTRAINT_TYPE_LABELS } from '../labels';

const FIELD_LABELS: Record<ActivityField, string> = {
  start: 'Start',
  finish: 'Finish',
  originalDuration: 'Original Duration',
  remainingDuration: 'Remaining Duration',
  totalFloat: 'Total Float',
  percentComplete: 'Activity % Complete',
  status: 'Status',
  calendar: 'Calendar',
  primaryConstraint: 'Primary Constraint',
  secondaryConstraint: 'Secondary Constraint',
  name: 'Activity Name',
  wbs: 'WBS',
  type: 'Activity Type',
  critical: 'Critical',
};

const SUMMARY_COLUMNS: SheetColumn[] = [
  { header: 'Item', type: 'text' },
  { header: 'Earlier' },
  { header: 'Later' },
  { header: 'Change' },
];

const ACTIVITY_COLUMNS: SheetColumn[] = [
  { header: 'Activity ID', type: 'text' },
  { header: 'Activity Name', type: 'text' },
  { header: 'Change', type: 'text' },
  { header: 'What Changed', type: 'text' },
  { header: 'Earlier Start', type: 'date' },
  { header: 'Later Start', type: 'date' },
  { header: 'Start Slip (calendar days)', type: 'number' },
  { header: 'Start Slip (working days)', type: 'number' },
  { header: 'Earlier Finish', type: 'date' },
  { header: 'Later Finish', type: 'date' },
  { header: 'Finish Slip (calendar days)', type: 'number' },
  { header: 'Finish Slip (working days)', type: 'number' },
  { header: 'Earlier Original Duration (days)', type: 'number' },
  { header: 'Later Original Duration (days)', type: 'number' },
  { header: 'Earlier Remaining Duration (days)', type: 'number' },
  { header: 'Later Remaining Duration (days)', type: 'number' },
  { header: 'Earlier Total Float (days)', type: 'number' },
  { header: 'Later Total Float (days)', type: 'number' },
  { header: 'Earlier Activity % Complete', type: 'number' },
  { header: 'Later Activity % Complete', type: 'number' },
  { header: 'Earlier Status', type: 'text' },
  { header: 'Later Status', type: 'text' },
  { header: 'Earlier Calendar', type: 'text' },
  { header: 'Later Calendar', type: 'text' },
  { header: 'Earlier Primary Constraint', type: 'text' },
  { header: 'Later Primary Constraint', type: 'text' },
  { header: 'Earlier Secondary Constraint', type: 'text' },
  { header: 'Later Secondary Constraint', type: 'text' },
  { header: 'Earlier Activity Name', type: 'text' },
  { header: 'Earlier WBS', type: 'text' },
  { header: 'Later WBS', type: 'text' },
  { header: 'Earlier Activity Type', type: 'text' },
  { header: 'Later Activity Type', type: 'text' },
  { header: 'Earlier Critical', type: 'boolean' },
  { header: 'Later Critical', type: 'boolean' },
];

const RELATIONSHIP_COLUMNS: SheetColumn[] = [
  { header: 'Change', type: 'text' },
  { header: 'Predecessor ID', type: 'text' },
  { header: 'Predecessor Project', type: 'text' },
  { header: 'Successor ID', type: 'text' },
  { header: 'Earlier Type', type: 'text' },
  { header: 'Later Type', type: 'text' },
  { header: 'Earlier Lag (days)', type: 'number' },
  { header: 'Later Lag (days)', type: 'number' },
];

/** "Finish On or Before 2026-05-15 17:00": the time of day is left out at midnight. */
function constraintText(constraint: Constraint | null): string | null {
  if (constraint === null) return null;
  const label = CONSTRAINT_TYPE_LABELS[constraint.type];
  if (constraint.date === null) return label;
  const iso = constraint.date.toISOString();
  const time = iso.slice(11, 16);
  return `${label} ${iso.slice(0, 10)}${time === '00:00' ? '' : ` ${time}`}`;
}

function summaryRows(comparison: ScheduleComparison): CellValue[][] {
  const { earlier, later, counts } = comparison;
  const both = (item: string, before: number, after: number): CellValue[] => [item, before, after, after - before];
  const change = (item: string, value: CellValue): CellValue[] => [item, null, null, value];
  const rows: CellValue[][] = [
    ['Project ID', earlier.projectId, later.projectId],
    ['Project Name', earlier.name, later.name],
    ['Data Date', earlier.dataDate, later.dataDate],
    change('Data Date Moved (calendar days)', comparison.dataDateMoved?.calendarDays),
    change('Data Date Moved (working days)', comparison.dataDateMoved?.workingDays),
    ['Finish', earlier.finish, later.finish],
    change('Finish Slip (calendar days)', comparison.finishSlip?.calendarDays),
    change('Finish Slip (working days)', comparison.finishSlip?.workingDays),
    both('Activities', earlier.activityCount, later.activityCount),
    both('Not Started', earlier.notStarted, later.notStarted),
    both('In Progress', earlier.inProgress, later.inProgress),
    both('Completed', earlier.completed, later.completed),
    both('Critical', earlier.criticalCount, later.criticalCount),
    both('Relationships', earlier.relationshipCount, later.relationshipCount),
    change('Activities Added', counts.activitiesAdded),
    change('Activities Deleted', counts.activitiesDeleted),
    change('Activities Changed', counts.activitiesChanged),
    change('Activities Unchanged', counts.activitiesUnchanged),
  ];
  for (const field of Object.keys(FIELD_LABELS) as ActivityField[]) {
    rows.push(change(`${FIELD_LABELS[field]} Changed`, counts.fields[field]));
  }
  rows.push(
    change('Became Critical', counts.becameCritical),
    change('No Longer Critical', counts.noLongerCritical),
    change('Finish Later', counts.finishLater),
    change('Finish Earlier', counts.finishEarlier),
    change('Relationships Added', counts.relationshipsAdded),
    change('Relationships Removed', counts.relationshipsRemoved),
    change('Relationships Changed', counts.relationshipsChanged),
  );
  if (comparison.workingDaysApproximate) {
    rows.push(change('Working Days', 'Estimates: a calendar of the later version could not be read'));
  }
  return rows;
}

function changedRow({ activityId, name, changes }: ChangedActivity): CellValue[] {
  return [
    activityId,
    name,
    'Changed',
    (Object.keys(FIELD_LABELS) as ActivityField[])
      .filter((field) => changes[field] !== undefined)
      .map((field) => FIELD_LABELS[field])
      .join(', '),
    changes.start?.before,
    changes.start?.after,
    changes.start?.slip?.calendarDays,
    changes.start?.slip?.workingDays,
    changes.finish?.before,
    changes.finish?.after,
    changes.finish?.slip?.calendarDays,
    changes.finish?.slip?.workingDays,
    changes.originalDuration?.before.days,
    changes.originalDuration?.after.days,
    changes.remainingDuration?.before.days,
    changes.remainingDuration?.after.days,
    changes.totalFloat?.before?.days,
    changes.totalFloat?.after?.days,
    changes.percentComplete?.before,
    changes.percentComplete?.after,
    changes.status && ACTIVITY_STATUS_LABELS[changes.status.before],
    changes.status && ACTIVITY_STATUS_LABELS[changes.status.after],
    changes.calendar?.before,
    changes.calendar?.after,
    changes.primaryConstraint && constraintText(changes.primaryConstraint.before),
    changes.primaryConstraint && constraintText(changes.primaryConstraint.after),
    changes.secondaryConstraint && constraintText(changes.secondaryConstraint.before),
    changes.secondaryConstraint && constraintText(changes.secondaryConstraint.after),
    changes.name?.before,
    changes.wbs?.before,
    changes.wbs?.after,
    changes.type && ACTIVITY_TYPE_LABELS[changes.type.before],
    changes.type && ACTIVITY_TYPE_LABELS[changes.type.after],
    changes.critical?.before,
    changes.critical?.after,
  ];
}

/** An added activity has its dates in the Later columns, a deleted one in the Earlier columns. */
function listedRow(activity: ListedActivity, change: 'Added' | 'Deleted'): CellValue[] {
  const added = change === 'Added';
  return [
    activity.activityId,
    activity.name,
    change,
    null,
    added ? null : activity.start,
    added ? activity.start : null,
    null,
    null,
    added ? null : activity.finish,
    added ? activity.finish : null,
  ];
}

function relationshipRow(relationship: ListedRelationship, change: 'Added' | 'Removed'): CellValue[] {
  const added = change === 'Added';
  return [
    change,
    relationship.predecessorId,
    relationship.predecessorProjectId,
    relationship.successorId,
    added ? null : relationship.type,
    added ? relationship.type : null,
    added ? null : relationship.lagDays,
    added ? relationship.lagDays : null,
  ];
}

/**
 * The sheets of a comparison: the project in both versions with the counts of each kind of
 * change, then the activities that changed, were added or were deleted, then the logic changes.
 *
 * In Activity Changes only the fields that differ are filled in. Changed activities come first,
 * the largest finish slip in calendar days at the top, then the added and the deleted ones.
 */
export function comparisonSheets(comparison: ScheduleComparison): SheetInput[] {
  const { activities, relationships } = comparison;
  return [
    { name: 'Comparison', columns: SUMMARY_COLUMNS, rows: summaryRows(comparison) },
    {
      name: 'Activity Changes',
      columns: ACTIVITY_COLUMNS,
      rows: [
        ...sortByFinishSlip(activities.changed).map(changedRow),
        ...activities.added.map((activity) => listedRow(activity, 'Added')),
        ...activities.deleted.map((activity) => listedRow(activity, 'Deleted')),
      ],
    },
    {
      name: 'Logic Changes',
      columns: RELATIONSHIP_COLUMNS,
      rows: [
        ...relationships.changed.map((relationship): CellValue[] => [
          'Changed',
          relationship.predecessorId,
          relationship.predecessorProjectId,
          relationship.successorId,
          relationship.before.type,
          relationship.after.type,
          relationship.before.lagDays,
          relationship.after.lagDays,
        ]),
        ...relationships.added.map((relationship) => relationshipRow(relationship, 'Added')),
        ...relationships.removed.map((relationship) => relationshipRow(relationship, 'Removed')),
      ],
    },
  ];
}

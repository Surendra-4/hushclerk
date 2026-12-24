import type { CellValue, SheetColumn, SheetInput } from '@odt/sheets';
import type { XerIndex } from '../../model/file-index';
import type { Project } from '../../model/types';
import type { Outline } from '../../schedule/outline';
import { ACTIVITY_STATUS_LABELS, ACTIVITY_TYPE_LABELS, CONSTRAINT_TYPE_LABELS } from '../labels';

/**
 * Dates are date columns: a cell shows the day and holds the time of day as well, as P6 does
 * when it is set not to show time. Durations and float are in days of the activity's calendar.
 */
const COLUMNS: SheetColumn[] = [
  { header: 'Activity ID', type: 'text' },
  { header: 'Activity Name', type: 'text' },
  { header: 'WBS', type: 'text' },
  { header: 'WBS Name', type: 'text' },
  { header: 'Activity Type', type: 'text' },
  { header: 'Status', type: 'text' },
  { header: 'Calendar', type: 'text' },
  { header: 'Original Duration (days)', type: 'number' },
  { header: 'Remaining Duration (days)', type: 'number' },
  { header: 'Start', type: 'date' },
  { header: 'Finish', type: 'date' },
  { header: 'Actual Start', type: 'date' },
  { header: 'Actual Finish', type: 'date' },
  { header: 'Early Start', type: 'date' },
  { header: 'Early Finish', type: 'date' },
  { header: 'Late Start', type: 'date' },
  { header: 'Late Finish', type: 'date' },
  { header: 'Total Float (days)', type: 'number' },
  { header: 'Free Float (days)', type: 'number' },
  { header: 'Activity % Complete', type: 'number' },
  { header: 'Critical', type: 'boolean' },
  { header: 'Primary Constraint', type: 'text' },
  { header: 'Primary Constraint Date', type: 'date' },
  { header: 'Secondary Constraint', type: 'text' },
  { header: 'Secondary Constraint Date', type: 'date' },
];

function* activityRows(project: Project, outline: Outline, index: XerIndex): Generator<CellValue[]> {
  for (const row of outline.rows) {
    if (row.kind !== 'activity') continue;
    const activity = project.activities[row.activityIndex];
    const wbs = activity.wbsUid === null ? undefined : index.wbs.get(activity.wbsUid);
    const calendar = activity.calendarUid === null ? undefined : index.calendars.get(activity.calendarUid);
    const { primaryConstraint, secondaryConstraint } = activity;
    yield [
      activity.activityId,
      activity.name,
      wbs?.code,
      wbs?.name,
      ACTIVITY_TYPE_LABELS[activity.type],
      ACTIVITY_STATUS_LABELS[activity.status],
      calendar?.name,
      activity.originalDurationDays,
      activity.remainingDurationDays,
      activity.start,
      activity.finish,
      activity.actualStart,
      activity.actualFinish,
      activity.earlyStart,
      activity.earlyFinish,
      activity.lateStart,
      activity.lateFinish,
      activity.totalFloatDays,
      activity.freeFloatDays,
      activity.percentComplete,
      activity.critical,
      primaryConstraint === null ? null : CONSTRAINT_TYPE_LABELS[primaryConstraint.type],
      primaryConstraint?.date,
      secondaryConstraint === null ? null : CONSTRAINT_TYPE_LABELS[secondaryConstraint.type],
      secondaryConstraint?.date,
    ];
  }
}

/** One row for each activity, in the order P6 lists them when grouped by WBS. */
export function activitySheet(project: Project, outline: Outline, index: XerIndex): SheetInput {
  return { name: 'Activities', columns: COLUMNS, rows: activityRows(project, outline, index) };
}

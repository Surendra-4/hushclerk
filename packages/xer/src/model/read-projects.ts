import type { RowReader } from '../parse/table-scanner';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { LAG_CALENDARS, TOTAL_FLOAT_SOURCES, readCode } from './p6-codes';
import type { CriticalDefinition, Project, ScheduleOptions } from './types';

/** A PROJECT row, with what is needed to assemble the project but is not part of it. */
export interface ProjectRow {
  project: Project;
  /**
   * P6 marks the projects that were chosen for export. The others are in the file only so that
   * relationships to their activities have something to point at. Null when the file has no
   * such column.
   */
  exported: boolean | null;
  /** The character between the levels of a WBS code. */
  wbsSeparator: string;
}

export function readProjectRows(rows: RowReader, projects: ProjectRow[], ids: Ids, issues: Issues): void {
  const uidColumn = rows.column('proj_id');
  const idColumn = rows.column('proj_short_name');
  const calendarColumn = rows.column('clndr_id');
  const dataDateColumn = rows.column('last_recalc_date');
  const plannedStartColumn = rows.column('plan_start_date');
  const mustFinishColumn = rows.column('plan_end_date');
  const scheduledFinishColumn = rows.column('scd_end_date');
  const criticalTypeColumn = rows.column('critical_path_type');
  const criticalFloatColumn = rows.column('critical_drtn_hr_cnt');
  const separatorColumn = rows.column('name_sep_char');
  const exportColumn = rows.column('export_flag');

  while (rows.next()) {
    const uid = ids.read(rows, uidColumn, 'project');
    if (uid === null) {
      issues.add('bad-rows', 'PROJECT');
      continue;
    }
    const projectId = rows.text(idColumn);
    const criticalDefinition: CriticalDefinition =
      rows.text(criticalTypeColumn).toLowerCase() === 'ct_drivpath'
        ? { by: 'longestPath' }
        : { by: 'totalFloat', thresholdHours: rows.number(criticalFloatColumn) ?? 0 };
    projects.push({
      project: {
        uid,
        projectId,
        name: projectId,
        dataDate: rows.date(dataDateColumn),
        plannedStart: rows.date(plannedStartColumn),
        mustFinishBy: rows.date(mustFinishColumn),
        scheduledFinish: rows.date(scheduledFinishColumn),
        defaultCalendarUid: ids.read(rows, calendarColumn, 'calendar'),
        criticalDefinition,
        scheduleOptions: null,
        wbs: [],
        activities: [],
        relationships: [],
        assignments: [],
        notes: [],
      },
      exported: exportColumn < 0 ? null : rows.flag(exportColumn),
      wbsSeparator: rows.text(separatorColumn) || '.',
    });
  }
}

/** Reads SCHEDOPTIONS rows into options by project uid. */
export function readScheduleOptionRows(rows: RowReader, options: Map<number, ScheduleOptions>, ids: Ids): void {
  const projectColumn = rows.column('proj_id');
  const retainedLogicColumn = rows.column('sched_retained_logic');
  const progressOverrideColumn = rows.column('sched_progress_override');
  const lagCalendarColumn = rows.column('sched_calendar_on_relationship_lag');
  const floatTypeColumn = rows.column('sched_float_type');
  const openCriticalColumn = rows.column('sched_open_critical_flag');
  const lagEarlyStartColumn = rows.column('sched_lag_early_start_flag');
  const expectedFinishColumn = rows.column('sched_use_expect_end_flag');

  while (rows.next()) {
    const projectUid = ids.read(rows, projectColumn, 'project');
    if (projectUid === null) continue;
    options.set(projectUid, {
      // The dialog's three choices are stored as two flags; neither set is Actual Dates.
      outOfSequence: rows.flag(retainedLogicColumn)
        ? 'retainedLogic'
        : rows.flag(progressOverrideColumn)
          ? 'progressOverride'
          : 'actualDates',
      lagCalendar: readCode(rows, lagCalendarColumn, LAG_CALENDARS, 'predecessor'),
      totalFloatFrom: readCode(rows, floatTypeColumn, TOTAL_FLOAT_SOURCES, 'finish'),
      openEndsCritical: rows.flag(openCriticalColumn),
      startToStartLagFromEarlyStart: rows.flag(lagEarlyStartColumn),
      usesExpectedFinish: rows.flag(expectedFinishColumn),
    });
  }
}

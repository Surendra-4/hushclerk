import { writeXlsx } from '@odt/sheets';
import type { ScheduleComparison } from '../compare/types';
import { indexXerFile } from '../model/file-index';
import type { Project, XerFile } from '../model/types';
import { buildOutline } from '../schedule/outline';
import { activitySheet } from './xlsx/activity-sheet';
import { comparisonSheets } from './xlsx/comparison-sheets';
import { relationshipSheet } from './xlsx/relationship-sheet';
import { wbsSheet } from './xlsx/wbs-sheet';

export interface ExportXlsxOptions {
  /** The project to export, when the file holds several. Default: the first. */
  project?: Project;
  /** A comparison to add to the workbook, as the sheets Comparison, Activity Changes and Logic Changes. */
  comparison?: ScheduleComparison;
}

/**
 * Writes one project of a file as an Excel workbook: Activities (one row each, in WBS order),
 * Relationships and WBS, and the sheets of a comparison when one is given.
 *
 * Dates are real dates that show the day and hold the time of day; durations, float and lag are
 * numbers of days, as their headers say; text that looks like a number, such as an Activity ID
 * of digits, stays text.
 */
export function exportXlsx(file: XerFile, options: ExportXlsxOptions = {}): Promise<Blob> {
  const project = options.project ?? file.projects[0];
  const index = indexXerFile(file);
  const outline = buildOutline(project);
  const sheets = [activitySheet(project, outline, index), relationshipSheet(project, index), wbsSheet(project, outline)];
  if (options.comparison !== undefined) sheets.push(...comparisonSheets(options.comparison));
  return writeXlsx(sheets);
}

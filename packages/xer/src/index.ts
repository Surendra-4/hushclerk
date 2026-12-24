/**
 * @odt/xer: reads Primavera P6 schedule exports (.xer) into a plain-data model, with the
 * critical path and the helpers a table and a Gantt chart need, compares two versions of a
 * schedule, and exports one to Excel or PDF. Runs in browsers, Web Workers and Node 22; nothing
 * here touches the network.
 */

export { readXer } from './read-xer';
export type { ReadXerOptions } from './read-xer';
export { XerError } from './xer-error';
export type { XerErrorCode } from './xer-error';
export { XER_ENCODINGS } from './parse/encoding';
export type * from './model/types';

export { indexXerFile } from './model/file-index';
export type { XerIndex } from './model/file-index';
export { buildOutline } from './schedule/outline';
export type { Outline, OutlineRow } from './schedule/outline';
export { drivingPath } from './schedule/driving-path';
export type { DrivingPath, DrivingPathTarget } from './schedule/driving-path';
export { createWorkCalendar } from './schedule/work-calendar';
export type { WorkCalendar } from './schedule/work-calendar';

export { compareSchedules } from './compare/compare-schedules';
export { sortByFinishSlip } from './compare/sort-by-finish-slip';
export type * from './compare/types';

export { exportXlsx } from './export/export-xlsx';
export type { ExportXlsxOptions } from './export/export-xlsx';
export { exportPdf, preloadPdfExport } from './export/export-pdf';
export type { ExportPdfOptions } from './export/export-pdf';
export type { PageSize } from './export/pdf/page-layout';
export { XerExportError } from './export/errors';
export type { XerExportErrorCode } from './export/errors';

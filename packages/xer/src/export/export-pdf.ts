import type { Project, XerFile } from '../model/types';
import type { PageSize } from './pdf/page-layout';

export interface ExportPdfOptions {
  /** The project to export, when the file holds several. Default: the first. */
  project?: Project;
  /**
   * Font files as bytes, most preferred first: TrueType or OpenType (.ttf or .otf; not .woff or
   * .woff2). Each character is drawn with the first font that has it, so give a text font such
   * as Noto Sans first and fonts for other scripts after it. A character that no font has is
   * shown as a placeholder. Only the fonts the schedule needs are embedded, and of those only
   * the glyphs used.
   */
  fonts: Uint8Array[];
  /** A bold companion of the first font, for the title and the WBS bands. Default: the first font. */
  boldFont?: Uint8Array;
  /** The sheet, which is always on its side. Default 'a4'. */
  pageSize?: PageSize;
  /** The moment the report is made, printed as a day in its title block and recorded in the file. Default: now. */
  createdAt?: Date;
}

/**
 * Writes one project of a file as a PDF report to print or attach, on A4 or A3 sheets on their
 * side: a title block (project, data date, the day the XER was exported and the day the report
 * was made), then the activity table with the Gantt chart beside it. WBS nodes are bands with a
 * summary bar, milestones are diamonds, critical activities are marked in the table and drawn
 * red, and the data date is a line down the chart. The column titles and the time scale head
 * every page, and every page is numbered. The whole schedule is fitted to the width of the chart.
 *
 * Everything is drawn as vectors and text in the fonts given; this package does not carry or
 * fetch a font. Letters that join, reorder or carry marks (Arabic, Devanagari, Thai and others)
 * are shaped by the font, and right-to-left text is put in drawing order.
 *
 * The code that makes the PDF, with the font engine and pdf-lib, is loaded on first use, so
 * that reading and viewing a schedule do not carry it.
 *
 * @throws XerExportError with code 'bad-request' without fonts, 'bad-font' for a font that
 * cannot be used.
 */
export async function exportPdf(file: XerFile, options: ExportPdfOptions): Promise<Blob> {
  const { scheduleReport } = await import('./pdf/schedule-report');
  return scheduleReport(file, options);
}

/**
 * Loads the code that makes the PDF without making one. A screen calls this once its page has
 * loaded, so that the export still works for a visitor who has gone offline since.
 */
export async function preloadPdfExport(): Promise<void> {
  await import('./pdf/schedule-report');
}

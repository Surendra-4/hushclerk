import { PDFDocument } from 'pdf-lib';
import type { XerFile } from '../../model/types';
import { buildOutline } from '../../schedule/outline';
import { XerExportError } from '../errors';
import type { ExportPdfOptions } from '../export-pdf';
import { activityIdWidth, drawPage, type Report } from './draw-report';
import { layoutPage } from './page-layout';
import { PageWriter } from './page-writer';
import { paginate } from './pagination';
import { ReportFont, openFont } from './report-fonts';
import { formatDay } from './report-text';
import { TextPainter } from './text-painter';
import { buildTimeScale } from './time-scale';

/**
 * Makes the PDF that `exportPdf` describes. pdf-lib holds the document, its pages and streams;
 * the pages' content and the fonts are written here, as `PageWriter` and `ReportFont` explain.
 */
export async function scheduleReport(file: XerFile, options: ExportPdfOptions): Promise<Blob> {
  if (options.fonts.length === 0) throw new XerExportError('bad-request', 'A PDF needs at least one font');
  const fontFiles = options.fonts.map(openFont);
  const boldFile = options.boldFont === undefined ? undefined : openFont(options.boldFont);
  const project = options.project ?? file.projects[0];
  const createdAt = options.createdAt ?? new Date();

  const pdf = await PDFDocument.create();
  pdf.setTitle(project.name);
  pdf.setCreationDate(createdAt);
  pdf.setModificationDate(createdAt);
  const regular = fontFiles.map((font) => new ReportFont(pdf.context, font));
  // What the bold font lacks is drawn in the regular fonts rather than as a placeholder.
  const bold = boldFile === undefined ? regular : [new ReportFont(pdf.context, boldFile), ...regular];
  const painter = new TextPainter(regular, bold);
  const layout = layoutPage(options.pageSize ?? 'a4', activityIdWidth(painter, project));

  const outline = buildOutline(project);
  const dataDate = project.dataDate?.getTime();
  const scale =
    outline.start === null || outline.finish === null
      ? null
      : buildTimeScale(
          Math.min(outline.start.getTime(), dataDate ?? Infinity),
          Math.max(outline.finish.getTime(), dataDate ?? -Infinity),
          layout.chartWidth,
        );

  const dataDateText = project.dataDate === null ? 'Data date not recorded' : `Data date ${formatDay(project.dataDate)}`;
  // The day of `createdAt` where the report is made, as a date whose UTC fields hold it.
  const createdDay = new Date(Date.UTC(createdAt.getFullYear(), createdAt.getMonth(), createdAt.getDate()));
  const report: Report = {
    project,
    rows: outline.rows,
    layout,
    scale,
    painter,
    capHeight: regular[0].capHeight,
    title: project.name,
    details: [
      project.projectId,
      dataDateText,
      ...(file.header.exportDate === null ? [] : [`XER exported ${formatDay(file.header.exportDate)}`]),
      `Report created ${formatDay(createdDay)}`,
      `${project.activities.length} activities`,
    ].join(' \u00b7 '),
    // The name comes last: it is the part that can be long, and what does not fit is cut at the end.
    footer: `${dataDateText} \u00b7 Durations and float in days \u00b7 ${project.name}`,
  };

  const pages = paginate(outline.rows.length, layout.firstPageRows, layout.otherPageRows, (row) => outline.rows[row].kind === 'wbs');
  pages.forEach((rows, pageIndex) => {
    const page = pdf.addPage([layout.width, layout.height]);
    const names = new Map<ReportFont, string>();
    const writer = new PageWriter((font) => {
      let name = names.get(font);
      if (name === undefined) {
        name = page.node.newFontDictionary('F', font.ref).toString();
        names.set(font, name);
      }
      return name;
    });
    drawPage(writer, report, rows, pageIndex, pages.length);
    page.node.addContentStream(pdf.context.register(pdf.context.flateStream(writer.content())));
  });

  // Fonts are written last, when every glyph of their subsets is known; a font that no page
  // draws with is not written at all.
  let written = 0;
  for (const font of new Set([...bold, ...regular])) {
    if (font.used) font.write(`${createdAt.getTime()} ${project.projectId} ${written++}`);
  }

  const bytes = await pdf.save();
  // pdf-lib's typings leave open that the bytes sit in shared memory, which a Blob does not take.
  const { buffer } = bytes;
  const part = buffer instanceof ArrayBuffer ? new Uint8Array(buffer, bytes.byteOffset, bytes.byteLength) : bytes.slice();
  return new Blob([part], { type: 'application/pdf' });
}

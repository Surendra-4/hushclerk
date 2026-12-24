import type { Activity, Project } from '../../model/types';
import type { OutlineRow } from '../../schedule/outline';
import { activityMarks } from './gantt-bars';
import { ID_TITLE, type ColumnKey, type PageLayout, type TableColumn } from './page-layout';
import type { PageWriter } from './page-writer';
import type { PageRows } from './pagination';
import { pdfColor } from './pdf-syntax';
import { formatActivityDay, formatDays } from './report-text';
import type { TextPainter, TextStyle } from './text-painter';
import { timeToX, type TimeScale, type TimeTick } from './time-scale';

/** Everything a page of the report is drawn from. */
export interface Report {
  project: Project;
  /** The rows of the whole report: WBS bands and activities, top to bottom. */
  rows: readonly OutlineRow[];
  layout: PageLayout;
  /** Null when no activity has a date: the chart is then left empty. */
  scale: TimeScale | null;
  painter: TextPainter;
  /** Height of the capital letters of the text font, in ems, which centres text in its row. */
  capHeight: number;
  title: string;
  /** The line under the title: Project ID, data date, export dates. */
  details: string;
  /** What the foot of every page says about the report. */
  footer: string;
}

const INK = pdfColor('#1f2933');
const MUTED = pdfColor('#5f6b7a');
const RULE = pdfColor('#9aa5b1');
const HAIRLINE = pdfColor('#e1e5ea');
const GRID = pdfColor('#eceff2');
const HEADER_FILL = pdfColor('#f1f3f5');
/** WBS bands, the project's own darkest; levels beyond the last share its shade. */
const BAND_FILLS = ['#d5dbe3', '#e2e6ec', '#edf0f4'].map(pdfColor);
/** P6's own convention: work done blue, work to do green, critical work red. */
const ACTUAL = pdfColor('#2f5da8');
const REMAINING = pdfColor('#4caf6d');
const CRITICAL = pdfColor('#d63b3b');
const SUMMARY = pdfColor('#39424e');
const DATA_DATE = pdfColor('#1b2a6b');

const TITLE_SIZE = 13;
const DETAILS_SIZE = 7.5;
const TEXT_SIZE = 6.5;
const SCALE_SIZE = 5.5;
/** Space between a cell's edge and its text. */
const PADDING = 3;
const BAND_INDENT = 5;
const DEEPEST_INDENT = 8;
const BAR_HEIGHT = 5;
const SUMMARY_HEIGHT = 2.4;
const DIAMOND = 3.2;

/** The width the Activity ID column needs for its title and the longest Activity ID of a project to be shown whole. */
export function activityIdWidth(painter: TextPainter, project: Project): number {
  let widest = painter.line(ID_TITLE, 'bold').width;
  for (const activity of project.activities) {
    widest = Math.max(widest, painter.line(activity.activityId, 'regular').width);
  }
  return widest * TEXT_SIZE + 2 * PADDING;
}

function drawCell(
  writer: PageWriter,
  report: Report,
  text: string,
  style: TextStyle,
  color: string,
  left: number,
  width: number,
  align: 'left' | 'right',
  baseline: number,
): void {
  const line = report.painter.fitted(text, style, TEXT_SIZE, width - 2 * PADDING);
  const x = align === 'right' ? left + width - PADDING - line.width * TEXT_SIZE : left + PADDING;
  writer.text(line, x, baseline, TEXT_SIZE, color);
}

function diamond(writer: PageWriter, x: number, y: number, color: string): void {
  writer.polygon([x, y + DIAMOND, x + DIAMOND, y, x, y - DIAMOND, x - DIAMOND, y], color);
}

/** A slim bar with a foot at each end, as P6 draws the span of a WBS band. */
function summaryBar(writer: PageWriter, from: number, to: number, y: number): void {
  const width = Math.max(to - from, SUMMARY_HEIGHT);
  writer.rectangle(from, y - SUMMARY_HEIGHT / 2, width, SUMMARY_HEIGHT, SUMMARY);
  writer.rectangle(from, y - SUMMARY_HEIGHT / 2 - 2, 1.2, 2, SUMMARY);
  writer.rectangle(from + width - 1.2, y - SUMMARY_HEIGHT / 2 - 2, 1.2, 2, SUMMARY);
}

function drawTitle(writer: PageWriter, report: Report): void {
  const { layout, painter } = report;
  const width = layout.right - layout.left;
  writer.text(painter.fitted(report.title, 'bold', TITLE_SIZE, width), layout.left, layout.top - 12, TITLE_SIZE, INK);
  writer.text(painter.fitted(report.details, 'regular', DETAILS_SIZE, width), layout.left, layout.top - 26, DETAILS_SIZE, MUTED);
}

/** The labels of one row of the time scale, each centred in its period when one of its forms fits. */
function drawTicks(writer: PageWriter, report: Report, scale: TimeScale, row: readonly TimeTick[], top: number, height: number): void {
  const { layout, painter } = report;
  const baseline = top - height / 2 - (report.capHeight * SCALE_SIZE) / 2;
  for (const tick of row) {
    const from = timeToX(scale, tick.start, layout.chartLeft, layout.chartWidth);
    const to = timeToX(scale, tick.end, layout.chartLeft, layout.chartWidth);
    if (tick.start > scale.start) writer.line(from, top, from, top - height, RULE, 0.25);
    for (const label of tick.labels) {
      const line = painter.line(label, 'regular');
      const width = line.width * SCALE_SIZE;
      if (width <= to - from - 2) {
        writer.text(line, from + (to - from - width) / 2, baseline, SCALE_SIZE, MUTED);
        break;
      }
    }
  }
}

/** The column titles and the time scale, which head every page. */
function drawHeader(writer: PageWriter, report: Report, top: number): void {
  const { layout, painter, scale } = report;
  const bottom = top - layout.headerHeight;
  writer.rectangle(layout.left, bottom, layout.right - layout.left, layout.headerHeight, HEADER_FILL);

  const lineHeight = TEXT_SIZE + 1.5;
  for (const column of layout.columns) {
    const block = column.title.length * lineHeight;
    column.title.forEach((words, i) => {
      const line = painter.fitted(words, 'bold', TEXT_SIZE, column.width - 2 * PADDING);
      const x = column.align === 'right' ? column.left + column.width - PADDING - line.width * TEXT_SIZE : column.left + PADDING;
      const y = bottom + (layout.headerHeight + block) / 2 - (i + 1) * lineHeight + (lineHeight - report.capHeight * TEXT_SIZE) / 2;
      writer.text(line, x, y, TEXT_SIZE, INK);
    });
  }

  if (scale !== null) {
    if (scale.upper.length === 0) {
      drawTicks(writer, report, scale, scale.lower, top, layout.headerHeight);
    } else {
      const half = layout.headerHeight / 2;
      drawTicks(writer, report, scale, scale.upper, top, half);
      drawTicks(writer, report, scale, scale.lower, top - half, half);
      writer.line(layout.chartLeft, top - half, layout.right, top - half, RULE, 0.25);
    }
  }
  writer.line(layout.left, top, layout.right, top, RULE, 0.6);
  writer.line(layout.left, bottom, layout.right, bottom, RULE, 0.6);
}

function activityCell(activity: Activity, key: ColumnKey): string {
  switch (key) {
    case 'id':
      return activity.activityId;
    case 'name':
      return activity.name;
    case 'originalDuration':
      return formatDays(activity.originalDurationDays);
    case 'remainingDuration':
      return formatDays(activity.remainingDurationDays);
    case 'start':
      return formatActivityDay(activity.start, activity.actualStart !== null);
    case 'finish':
      return formatActivityDay(activity.finish, activity.actualFinish !== null);
    case 'totalFloat':
      return formatDays(activity.totalFloatDays);
  }
}

function column(layout: PageLayout, key: ColumnKey): TableColumn {
  const found = layout.columns.find((candidate) => candidate.key === key);
  if (found === undefined) throw new Error(`The table has no ${key} column`);
  return found;
}

/** A WBS band: its code and name indented by its level, the dates of everything under it, and a bar over their span. */
function drawBand(writer: PageWriter, report: Report, row: Extract<OutlineRow, { kind: 'wbs' }>, bottom: number): void {
  const { layout, scale, project } = report;
  const node = project.wbs[row.wbsIndex];
  const baseline = bottom + (layout.rowHeight - report.capHeight * TEXT_SIZE) / 2;

  const indent = Math.min(row.level, DEEPEST_INDENT) * BAND_INDENT;
  const textLeft = layout.left + layout.markerWidth + indent;
  const textRight = column(layout, 'originalDuration').left;
  drawCell(writer, report, `${node.code} \u2013 ${node.name}`, 'bold', INK, textLeft, textRight - textLeft, 'left', baseline);
  for (const key of ['start', 'finish'] as const) {
    const { left, width } = column(layout, key);
    drawCell(writer, report, formatActivityDay(row[key], false), 'bold', INK, left, width, 'left', baseline);
  }

  if (scale !== null && row.start !== null && row.finish !== null) {
    const from = timeToX(scale, row.start.getTime(), layout.chartLeft, layout.chartWidth);
    const to = timeToX(scale, row.finish.getTime(), layout.chartLeft, layout.chartWidth);
    summaryBar(writer, from, to, bottom + layout.rowHeight / 2);
  }
}

function drawActivity(writer: PageWriter, report: Report, activity: Activity, bottom: number): void {
  const { layout, scale, project } = report;
  const middle = bottom + layout.rowHeight / 2;
  const baseline = bottom + (layout.rowHeight - report.capHeight * TEXT_SIZE) / 2;
  if (activity.critical) writer.rectangle(layout.left + 2, middle - 1.6, 3.2, 3.2, CRITICAL);
  for (const { key, left, width, align } of layout.columns) {
    drawCell(writer, report, activityCell(activity, key), 'regular', INK, left, width, align, baseline);
  }

  if (scale === null) return;
  const toX = (time: number): number => timeToX(scale, time, layout.chartLeft, layout.chartWidth);
  for (const mark of activityMarks(activity, project.dataDate, toX)) {
    if (mark.kind === 'milestone') {
      diamond(writer, mark.x, middle, mark.critical ? CRITICAL : INK);
    } else {
      const color = mark.role === 'actual' ? ACTUAL : mark.role === 'critical' ? CRITICAL : REMAINING;
      writer.rectangle(mark.x, middle - BAR_HEIGHT / 2, mark.width, BAR_HEIGHT, color);
    }
  }
}

/** The foot of a page: what the report is, what the marks of the chart mean, and the page number. */
function drawFooter(writer: PageWriter, report: Report, pageNumber: number, pageCount: number): void {
  const { layout, painter } = report;
  const baseline = layout.bottom + 2;
  const middle = baseline + (report.capHeight * TEXT_SIZE) / 2;
  const width = layout.right - layout.left;
  writer.line(layout.left, layout.bottom + layout.footerHeight - 4, layout.right, layout.bottom + layout.footerHeight - 4, RULE, 0.6);
  writer.text(painter.fitted(report.footer, 'regular', TEXT_SIZE, width * 0.36), layout.left, baseline, TEXT_SIZE, MUTED);

  const page = painter.line(`Page ${pageNumber} of ${pageCount}`, 'regular');
  writer.text(page, layout.right - page.width * TEXT_SIZE, baseline, TEXT_SIZE, MUTED);

  let x = layout.left + width * 0.4;
  const label = (words: string): void => {
    const line = painter.line(words, 'regular');
    writer.text(line, x, baseline, TEXT_SIZE, MUTED);
    x += line.width * TEXT_SIZE + 10;
  };
  for (const [color, words] of [
    [ACTUAL, 'Actual'],
    [REMAINING, 'Remaining'],
    [CRITICAL, 'Critical'],
  ]) {
    writer.rectangle(x, middle - BAR_HEIGHT / 2, 10, BAR_HEIGHT, color);
    x += 13;
    label(words);
  }
  diamond(writer, x + DIAMOND, middle, INK);
  x += 2 * DIAMOND + 3;
  label('Milestone');
  summaryBar(writer, x, x + 10, middle + 1);
  x += 13;
  label('WBS summary');
  writer.line(x + 1, middle - 3.5, x + 1, middle + 3.5, DATA_DATE, 0.9);
  x += 5;
  label('Data date');
}

/**
 * Draws one page: the title block on the first, then the column titles and time scale, the rows
 * of the page with their bars, the grid and the data date line, and the foot.
 */
export function drawPage(writer: PageWriter, report: Report, rows: PageRows, pageIndex: number, pageCount: number): void {
  const { layout, scale, project } = report;
  if (pageIndex === 0) drawTitle(writer, report);
  const headerTop = pageIndex === 0 ? layout.top - layout.titleHeight : layout.top;
  const bodyTop = headerTop - layout.headerHeight;
  const bodyBottom = bodyTop - (rows.to - rows.from) * layout.rowHeight;

  // The shading of the bands first, then the grid over it, then the rows, so that bars lie on top of the grid.
  for (let i = rows.from; i < rows.to; i++) {
    const row = report.rows[i];
    if (row.kind !== 'wbs') continue;
    const bottom = bodyTop - (i - rows.from + 1) * layout.rowHeight;
    const fill = BAND_FILLS[Math.min(row.level, BAND_FILLS.length - 1)];
    writer.rectangle(layout.left, bottom, layout.right - layout.left, layout.rowHeight, fill);
  }
  if (scale !== null) {
    for (const tick of scale.lower) {
      if (tick.start === scale.start) continue;
      const x = timeToX(scale, tick.start, layout.chartLeft, layout.chartWidth);
      writer.line(x, bodyTop, x, bodyBottom, GRID, 0.25);
    }
    for (const tick of scale.upper) {
      if (tick.start === scale.start) continue;
      const x = timeToX(scale, tick.start, layout.chartLeft, layout.chartWidth);
      writer.line(x, bodyTop, x, bodyBottom, HAIRLINE, 0.4);
    }
  }
  for (let i = rows.from; i < rows.to; i++) {
    const row = report.rows[i];
    const bottom = bodyTop - (i - rows.from + 1) * layout.rowHeight;
    if (row.kind === 'activity') drawActivity(writer, report, project.activities[row.activityIndex], bottom);
    else drawBand(writer, report, row, bottom);
    writer.line(layout.left, bottom, layout.right, bottom, HAIRLINE, 0.25);
  }
  writer.line(layout.chartLeft, headerTop, layout.chartLeft, bodyBottom, RULE, 0.5);
  if (scale !== null && project.dataDate !== null) {
    const x = timeToX(scale, project.dataDate.getTime(), layout.chartLeft, layout.chartWidth);
    writer.line(x, bodyTop, x, bodyBottom, DATA_DATE, 0.9);
  }

  drawHeader(writer, report, headerTop);
  drawFooter(writer, report, pageIndex + 1, pageCount);
}

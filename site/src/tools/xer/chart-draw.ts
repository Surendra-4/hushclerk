/**
 * Draws one frame of the Gantt chart on a canvas: the two tiers of the time scale, the grid, and
 * the marks of the rows in view. Everything it needs comes in as a ChartFrame, so the same frame
 * can be asked which mark lies under the pointer.
 */
import { earlierMarkOf, extentOf, marksOf } from './chart-marks';
import type { RowMarks, Segment } from './chart-marks';
import type { Row } from './protocol';
import { tiersFor, timeAt, unitLabels, unitsIn, xOf } from './time-scale';
import type { TimeScale, TimeSpan, TimeUnit } from './time-scale';

/** The chart's colours, as the stylesheet resolves them. */
export interface ChartPalette {
  ground: string;
  headGround: string;
  headText: string;
  bandGround: string;
  selectedGround: string;
  line: string;
  strongLine: string;
  /** The part of a bar that is done. */
  done: string;
  /** The part still to do, and the line around it. */
  rest: string;
  restEdge: string;
  critical: string;
  /** WBS bands and milestones. */
  summary: string;
  /** The earlier version's bars, while two versions are compared. */
  earlier: string;
  dataDate: string;
}

/** The text of the time scale. */
export interface ChartFont {
  family: string;
  /** In pixels. */
  size: number;
}

/** Everything one frame shows. Lengths are CSS pixels. */
export interface ChartFrame {
  width: number;
  height: number;
  /** Height of the time scale, which has two tiers of equal height. */
  headHeight: number;
  rowHeight: number;
  /** The time scale, with its origin at the left edge of the view. */
  scale: TimeScale;
  /** The first row to draw and one past the last. */
  firstRow: number;
  endRow: number;
  /** How far below the time scale the first row begins; negative when it is partly scrolled away. */
  firstRowTop: number;
  /** The row at an index, or undefined while it is being fetched. */
  rowAt: (index: number) => Row | undefined;
  selectedRow: number | null;
  dataDate: number | null;
  /** Draw the part still to do of every critical activity in the critical colour. */
  markCritical: boolean;
  /** Two versions are compared: leave room under each bar for the earlier one. */
  comparing: boolean;
}

/** Which mark of which row lies under a point. */
export interface ChartHit {
  row: number;
  version: 'current' | 'earlier';
}

/** Where the marks sit within a row. */
interface RowLayout {
  barTop: number;
  barHeight: number;
  bandTop: number;
  bandHeight: number;
  /** The points at the two ends of a band reach this far below it. */
  bandCap: number;
  milestoneRadius: number;
  earlierTop: number;
  earlierHeight: number;
}

/** Space between the edge of a cell of the time scale and its label. */
const LABEL_INSET = 6;
/** How near a mark the pointer has to be to count as on it. */
const HIT_SLOP = 3;
/** Marks further than this outside the view are not drawn, and long ones are cut off there. */
const OUTSIDE = 16;

function layoutOf(rowHeight: number, comparing: boolean): RowLayout {
  const barHeight = Math.round(rowHeight * 0.375);
  const earlierHeight = Math.round(rowHeight * 0.16);
  // With the earlier bar under it, the pair is centred instead of the bar alone.
  const barTop = Math.round((rowHeight - barHeight - (comparing ? earlierHeight + 2 : 0)) / 2);
  const bandHeight = Math.round(barHeight / 2);
  return {
    barTop,
    barHeight,
    bandTop: barTop + 1,
    bandHeight,
    bandCap: barHeight - bandHeight - 1,
    milestoneRadius: Math.round(barHeight / 2) + 1,
    earlierTop: barTop + barHeight + 2,
    earlierHeight,
  };
}

function rowTop(frame: ChartFrame, index: number): number {
  return frame.headHeight + frame.firstRowTop + (index - frame.firstRow) * frame.rowHeight;
}

/** A segment in whole pixels, cut off a little outside the view; null when none of it is in view. */
function inView(segment: Segment, width: number): { left: number; right: number } | null {
  const left = Math.round(segment.x);
  const right = Math.max(left + 1, Math.round(segment.x + segment.width));
  if (right < -OUTSIDE || left > width + OUTSIDE) return null;
  return { left: Math.max(left, -OUTSIDE), right: Math.min(right, width + OUTSIDE) };
}

function drawRowGrounds(ctx: CanvasRenderingContext2D, frame: ChartFrame, palette: ChartPalette): void {
  for (let index = frame.firstRow; index < frame.endRow; index++) {
    const top = rowTop(frame, index);
    const ground =
      index === frame.selectedRow
        ? palette.selectedGround
        : frame.rowAt(index)?.kind === 'wbs'
          ? palette.bandGround
          : null;
    if (ground !== null) {
      ctx.fillStyle = ground;
      ctx.fillRect(0, top, frame.width, frame.rowHeight);
    }
    ctx.fillStyle = palette.line;
    ctx.fillRect(0, top + frame.rowHeight - 1, frame.width, 1);
  }
}

function drawGridLines(
  ctx: CanvasRenderingContext2D,
  frame: ChartFrame,
  view: TimeSpan,
  unit: TimeUnit,
  colour: string,
): void {
  ctx.fillStyle = colour;
  for (const cell of unitsIn(unit, view)) {
    ctx.fillRect(Math.round(xOf(frame.scale, cell.start)), frame.headHeight, 1, frame.height - frame.headHeight);
  }
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - radius);
  ctx.lineTo(x + radius, y);
  ctx.lineTo(x, y + radius);
  ctx.lineTo(x - radius, y);
  ctx.closePath();
}

function drawBar(
  ctx: CanvasRenderingContext2D,
  marks: Extract<RowMarks, { kind: 'bar' }>,
  top: number,
  layout: RowLayout,
  width: number,
  critical: boolean,
  palette: ChartPalette,
): void {
  const done = marks.done === null ? null : inView(marks.done, width);
  const rest = marks.rest === null ? null : inView(marks.rest, width);
  // The two parts are one bar when the second begins where the first ends.
  const joined = done !== null && rest !== null && rest.left <= done.right;
  const y = top + layout.barTop;
  if (done !== null) {
    ctx.fillStyle = palette.done;
    ctx.fillRect(done.left, y, done.right - done.left, layout.barHeight);
  }
  if (rest === null) return;
  const left = joined && done !== null ? done.right : rest.left;
  const span = Math.max(1, rest.right - left);
  if (critical) {
    ctx.fillStyle = palette.critical;
    ctx.fillRect(left, y, span, layout.barHeight);
    return;
  }
  // Drawn as an outline with a pale filling, so that work still to do reads as hollow beside work
  // that is done, whatever the colours.
  ctx.fillStyle = palette.restEdge;
  ctx.fillRect(left, y, span, layout.barHeight);
  if (span > 2) {
    ctx.fillStyle = palette.rest;
    ctx.fillRect(left + (joined ? 0 : 1), y + 1, span - (joined ? 1 : 2), layout.barHeight - 2);
  }
}

function drawBand(
  ctx: CanvasRenderingContext2D,
  bar: Segment,
  top: number,
  layout: RowLayout,
  width: number,
  palette: ChartPalette,
): void {
  const span = inView(bar, width);
  if (span === null) return;
  const y = top + layout.bandTop;
  const bottom = y + layout.bandHeight;
  const cap = Math.min(layout.bandCap, (span.right - span.left) / 2);
  ctx.fillStyle = palette.summary;
  ctx.beginPath();
  ctx.moveTo(span.left, y);
  ctx.lineTo(span.right, y);
  ctx.lineTo(span.right, bottom + cap);
  ctx.lineTo(span.right - cap, bottom);
  ctx.lineTo(span.left + cap, bottom);
  ctx.lineTo(span.left, bottom + cap);
  ctx.closePath();
  ctx.fill();
}

function drawMilestone(
  ctx: CanvasRenderingContext2D,
  marks: Extract<RowMarks, { kind: 'milestone' }>,
  top: number,
  frame: ChartFrame,
  layout: RowLayout,
  colour: string,
  ground: string,
): void {
  const x = Math.round(marks.x);
  if (x < -OUTSIDE || x > frame.width + OUTSIDE) return;
  const y = top + layout.barTop + layout.barHeight / 2;
  if (marks.done) {
    drawDiamond(ctx, x, y, layout.milestoneRadius);
    ctx.fillStyle = colour;
    ctx.fill();
    return;
  }
  // A milestone still to come is hollow, as the part of a bar still to do is.
  drawDiamond(ctx, x, y, layout.milestoneRadius - 0.75);
  ctx.fillStyle = ground;
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawEarlier(
  ctx: CanvasRenderingContext2D,
  row: Row,
  top: number,
  frame: ChartFrame,
  layout: RowLayout,
  palette: ChartPalette,
): void {
  if (row.earlier === undefined) return;
  const marks = earlierMarkOf(row, row.earlier, frame.scale);
  if (marks.kind === 'milestone') {
    drawMilestone(ctx, marks, top, frame, layout, palette.earlier, palette.ground);
  } else if (marks.kind === 'bar' && marks.rest !== null) {
    const span = inView(marks.rest, frame.width);
    if (span === null) return;
    ctx.fillStyle = palette.earlier;
    ctx.fillRect(span.left, top + layout.earlierTop, span.right - span.left, layout.earlierHeight);
  }
}

function drawRows(ctx: CanvasRenderingContext2D, frame: ChartFrame, palette: ChartPalette): void {
  const layout = layoutOf(frame.rowHeight, frame.comparing);
  for (let index = frame.firstRow; index < frame.endRow; index++) {
    const row = frame.rowAt(index);
    if (row === undefined) continue;
    const top = rowTop(frame, index);
    drawEarlier(ctx, row, top, frame, layout, palette);
    const marks = marksOf(row, frame.scale);
    const critical = frame.markCritical && row.kind === 'activity' && row.critical;
    if (marks.kind === 'bar') {
      drawBar(ctx, marks, top, layout, frame.width, critical, palette);
    } else if (marks.kind === 'band') {
      drawBand(ctx, marks.bar, top, layout, frame.width, palette);
    } else if (marks.kind === 'milestone') {
      const ground = index === frame.selectedRow ? palette.selectedGround : palette.ground;
      drawMilestone(ctx, marks, top, frame, layout, critical ? palette.critical : palette.summary, ground);
    }
  }
}

function drawDataDate(ctx: CanvasRenderingContext2D, frame: ChartFrame, palette: ChartPalette): void {
  if (frame.dataDate === null) return;
  const x = Math.round(xOf(frame.scale, frame.dataDate));
  if (x < -OUTSIDE || x > frame.width + OUTSIDE) return;
  ctx.fillStyle = palette.dataDate;
  ctx.fillRect(x - 1, frame.headHeight, 2, frame.height - frame.headHeight);
  // A small flag where the line meets the time scale, so that it can be told from a grid line.
  ctx.beginPath();
  ctx.moveTo(x - 5, frame.headHeight);
  ctx.lineTo(x + 5, frame.headHeight);
  ctx.lineTo(x, frame.headHeight + 6);
  ctx.closePath();
  ctx.fill();
}

/** The first of a cell's labels that fits in `room`, with its width; undefined when none does. */
function fittingLabel(
  ctx: CanvasRenderingContext2D,
  labels: readonly string[],
  room: number,
): { text: string; width: number } | undefined {
  for (const text of labels) {
    const { width } = ctx.measureText(text);
    if (width <= room) return { text, width };
  }
  return undefined;
}

function drawUpperTier(
  ctx: CanvasRenderingContext2D,
  frame: ChartFrame,
  view: TimeSpan,
  unit: TimeUnit,
  palette: ChartPalette,
): void {
  const tier = frame.headHeight / 2;
  ctx.textAlign = 'left';
  for (const cell of unitsIn(unit, view)) {
    const left = xOf(frame.scale, cell.start);
    const right = xOf(frame.scale, cell.end);
    ctx.fillStyle = palette.strongLine;
    ctx.fillRect(Math.round(left), 0, 1, frame.headHeight);
    // A cell that runs past an edge of the view is labelled in the part of it that shows, with
    // whichever of its labels fits there, so that a month under way still says which month it is
    // and no label is ever cut off.
    const from = Math.max(left, 0);
    const label = fittingLabel(ctx, unitLabels(unit, cell.start, 'upper'), Math.min(right, frame.width) - from - 2 * LABEL_INSET);
    if (label === undefined) continue;
    ctx.fillStyle = palette.headText;
    ctx.fillText(label.text, from + LABEL_INSET, tier / 2 + 1);
  }
}

/**
 * Years too narrow for a label are labelled at every second, fifth, tenth year, whichever is the
 * first that leaves room.
 */
function yearStride(ctx: CanvasRenderingContext2D, yearWidth: number): number {
  const room = ctx.measureText('0000').width + 2 * LABEL_INSET;
  return [2, 5, 10, 20, 50, 100].find((years) => years * yearWidth >= room) ?? 1000;
}

function drawLowerTier(
  ctx: CanvasRenderingContext2D,
  frame: ChartFrame,
  view: TimeSpan,
  unit: TimeUnit,
  palette: ChartPalette,
): void {
  const tier = frame.headHeight / 2;
  const middle = tier + tier / 2 + 1;
  const cells = unitsIn(unit, view);
  const first = cells[0];
  const stride =
    unit === 'year' && first !== undefined ? yearStride(ctx, xOf(frame.scale, first.end) - xOf(frame.scale, first.start)) : 1;
  for (const cell of cells) {
    const left = xOf(frame.scale, cell.start);
    const right = xOf(frame.scale, cell.end);
    ctx.fillStyle = palette.line;
    ctx.fillRect(Math.round(left), tier, 1, tier);
    const labels = unitLabels(unit, cell.start, 'lower');
    // A cell cut off by an edge of the view is labelled in the part of it that shows, if its label
    // fits there, and otherwise goes without rather than show half of it.
    const from = Math.max(left, 0);
    const to = Math.min(right, frame.width);
    const label = fittingLabel(ctx, labels, to - from - 4);
    ctx.fillStyle = palette.headText;
    if (label !== undefined) {
      ctx.textAlign = 'center';
      ctx.fillText(label.text, (from + to) / 2, middle);
    } else if (unit === 'year' && left >= 0 && new Date(cell.start).getUTCFullYear() % stride === 0) {
      ctx.textAlign = 'left';
      ctx.fillText(labels[0], left + 4, middle);
    }
  }
}

function drawHead(ctx: CanvasRenderingContext2D, frame: ChartFrame, view: TimeSpan, palette: ChartPalette, font: ChartFont): void {
  const { upper, lower } = tiersFor(frame.scale.pxPerDay);
  const tier = frame.headHeight / 2;
  ctx.fillStyle = palette.headGround;
  ctx.fillRect(0, 0, frame.width, frame.headHeight);
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${font.size}px ${font.family}`;
  drawUpperTier(ctx, frame, view, upper, palette);
  ctx.font = `500 ${font.size}px ${font.family}`;
  drawLowerTier(ctx, frame, view, lower, palette);
  ctx.fillStyle = palette.line;
  ctx.fillRect(0, Math.round(tier), frame.width, 1);
  ctx.fillRect(0, frame.headHeight - 1, frame.width, 1);
}

/** Draws a frame. The context's units must be CSS pixels: scale it by the device pixel ratio first. */
export function drawChart(
  ctx: CanvasRenderingContext2D,
  frame: ChartFrame,
  palette: ChartPalette,
  font: ChartFont,
): void {
  const { upper, lower } = tiersFor(frame.scale.pxPerDay);
  const view: TimeSpan = { start: frame.scale.origin, end: timeAt(frame.scale, frame.width) };

  ctx.fillStyle = palette.ground;
  ctx.fillRect(0, 0, frame.width, frame.height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, frame.headHeight, frame.width, frame.height - frame.headHeight);
  ctx.clip();
  drawRowGrounds(ctx, frame, palette);
  drawGridLines(ctx, frame, view, lower, palette.line);
  drawGridLines(ctx, frame, view, upper, palette.strongLine);
  drawRows(ctx, frame, palette);
  drawDataDate(ctx, frame, palette);
  ctx.restore();

  drawHead(ctx, frame, view, palette, font);
}

function reaches(extent: Segment | null, x: number): boolean {
  return extent !== null && x >= extent.x - HIT_SLOP && x <= extent.x + extent.width + HIT_SLOP;
}

/**
 * The mark under a point of the frame, if there is one. Anywhere in a row's height counts, as
 * long as the point is level with the mark along the time axis; where the current and the
 * earlier bar both reach, the earlier one is taken only from its own strip.
 */
export function markAt(frame: ChartFrame, x: number, y: number): ChartHit | null {
  if (y < frame.headHeight) return null;
  const index = frame.firstRow + Math.floor((y - frame.headHeight - frame.firstRowTop) / frame.rowHeight);
  if (index < frame.firstRow || index >= frame.endRow) return null;
  const row = frame.rowAt(index);
  if (row === undefined) return null;

  const layout = layoutOf(frame.rowHeight, frame.comparing);
  const onCurrent = reaches(extentOf(marksOf(row, frame.scale), layout.milestoneRadius), x);
  const onEarlier =
    row.earlier !== undefined &&
    reaches(extentOf(earlierMarkOf(row, row.earlier, frame.scale), layout.milestoneRadius), x);
  if (onEarlier && (!onCurrent || y - rowTop(frame, index) >= layout.earlierTop)) return { row: index, version: 'earlier' };
  return onCurrent ? { row: index, version: 'current' } : null;
}

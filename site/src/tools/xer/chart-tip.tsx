import type { ReadonlySignal } from '@preact/signals';
import { DatedText } from './dated-text';
import { formatDateCell, formatDays, formatPercent, formatSpan } from './format';
import type { ActivityRow, Row } from './protocol';
import { markCritical } from './store';
import { STATUS_NAMES } from './words';

/** Distance between the pointer, or a row, and the note that describes its bar. */
const GAP = 10;
/** What a note takes with a name of two or three lines, in rows of the chart. */
const ROWS_TALL = 4;
/** The closest the note comes to the side of the chart, in pixels. The stylesheet leaves as much when it limits the width. */
const EDGE = 4;

/** A bar that is being described, and where. Lengths are pixels from the chart's top left corner. */
export interface Tip {
  row: Row;
  /** Whether it is the row's own bar or the earlier version's, while two versions are compared. */
  version: 'current' | 'earlier';
  x: number;
  /** The top edge of the row. */
  rowTop: number;
}

export interface ChartTipProps {
  /** The bar under the pointer, if there is one. */
  pointed: ReadonlySignal<Tip | null>;
  /** The pointer has come onto the note, or gone from it. */
  onEnter: () => void;
  onLeave: () => void;
  /** What to describe while the pointer is on nothing: the bar of the row the keyboard is on. */
  fallback: Tip | null;
  /** Size of the chart, to keep the note inside it. */
  width: number;
  height: number;
  rowHeight: number;
}

/** The dates of an activity as its table cells give them; a milestone has one. */
function dates(row: ActivityRow): string {
  const start = formatDateCell(row.start, row.startMark);
  const finish = formatDateCell(row.finish, row.finishMark);
  if (row.shape === 'startMilestone') return `Start ${start}`;
  if (row.shape === 'finishMilestone') return `Finish ${finish}`;
  return `Start ${start}, finish ${finish}`;
}

/** How far along an activity is, and its float where P6 gives one: "Total float 5d, in progress, 40% complete". */
function progress(row: ActivityRow): string {
  const status =
    row.status === 'inProgress'
      ? `${STATUS_NAMES.inProgress}, ${formatPercent(row.percentComplete)} complete`
      : STATUS_NAMES[row.status];
  return row.totalFloatDays === null
    ? status
    : `Total float ${formatDays(row.totalFloatDays)}, ${status.charAt(0).toLowerCase()}${status.slice(1)}`;
}

function Activity({ row }: { row: ActivityRow }) {
  return (
    <>
      <strong>
        {row.activityId} {row.name}
      </strong>
      <span>
        <DatedText text={dates(row)} />
      </span>
      <span>{progress(row)}</span>
      {markCritical.value && row.critical && <span class="xer-tip-critical">Critical</span>}
    </>
  );
}

/**
 * Says what a bar of the chart is: the activity's ID, name, dates and float, a band's name and
 * span, or the dates the earlier version had. It opens beside the pointer, on the side with more
 * room, and stays while the pointer is on it, to be read closer or copied from. A note wider than that
 * room moves back over the pointer's column until it is inside the chart; it lies above or below the
 * row, so it never covers the bar it describes. The one for the keyboard's row lets the pointer through.
 *
 * It is above wherever there is room. What follows in a schedule is drawn below and to the right, and a note
 * that lay there would stop the pointer on its way from one bar to the next.
 */
export function ChartTip({ pointed, onEnter, onLeave, fallback, width, height, rowHeight }: ChartTipProps) {
  const tip = pointed.value ?? fallback;
  if (tip === null) return null;
  const { row, version, x, rowTop } = tip;
  // The room beside the pointer. A percentage in `translate` is a share of the note's own width.
  const room = Math.max(x, width - x) - GAP - EDGE;
  const above = rowTop >= ROWS_TALL * rowHeight;
  const [side, sideways] =
    x < width / 2
      ? [{ insetInlineStart: `${x + GAP}px` }, `min(0px, ${room}px - 100%)`]
      : [{ insetInlineEnd: `${width - x + GAP}px` }, `max(0px, 100% - ${room}px)`];
  const place = above
    ? // One that is taller still comes down until it is inside the chart.
      { ...side, insetBlockEnd: `${height - rowTop + GAP / 2}px`, translate: `${sideways} max(0px, 100% - ${rowTop - GAP / 2 - EDGE}px)` }
    : { ...side, insetBlockStart: `${rowTop + rowHeight + GAP / 2}px`, translate: sideways };

  return (
    <div
      class="xer-tip"
      aria-hidden="true"
      data-pointed={pointed.value === null ? undefined : ''}
      style={place}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      {version === 'earlier' && row.earlier !== undefined ? (
        <>
          <strong>{row.kind === 'activity' ? `${row.activityId} ${row.name}` : row.name}</strong>
          <span>
            <DatedText text={`Earlier version: ${formatSpan(row.earlier.start, row.earlier.finish)}`} />
          </span>
        </>
      ) : row.kind === 'activity' ? (
        <Activity row={row} />
      ) : (
        <>
          <strong>{row.name}</strong>
          <span>{row.code}</span>
          <span>
            <DatedText text={formatSpan(row.start, row.finish)} />
          </span>
        </>
      )}
    </div>
  );
}

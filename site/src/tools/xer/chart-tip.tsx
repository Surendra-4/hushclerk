import type { ReadonlySignal } from '@preact/signals';
import { formatDateCell, formatDays, formatPercent, formatSpan } from './format';
import type { ActivityRow, Row } from './protocol';
import { markCritical } from './store';
import { STATUS_NAMES } from './words';

/** Distance between the pointer, or a row, and the note that describes its bar. */
const GAP = 10;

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
      <span>{dates(row)}</span>
      <span>{progress(row)}</span>
      {markCritical.value && row.critical && <span class="xer-tip-critical">Critical</span>}
    </>
  );
}

/**
 * Says what a bar of the chart is: the activity's ID, name, dates and float, a band's name and
 * span, or the dates the earlier version had. It sits beside the pointer, on whichever side has
 * room, and takes no clicks.
 */
export function ChartTip({ pointed, fallback, width, height, rowHeight }: ChartTipProps) {
  const tip = pointed.value ?? fallback;
  if (tip === null) return null;
  const { row, version, x, rowTop } = tip;
  const across = x < width / 2 ? { insetInlineStart: `${x + GAP}px` } : { insetInlineEnd: `${width - x + GAP}px` };
  const down =
    rowTop < height * 0.6
      ? { insetBlockStart: `${rowTop + rowHeight + GAP / 2}px` }
      : { insetBlockEnd: `${height - rowTop + GAP / 2}px` };

  return (
    <div class="xer-tip" aria-hidden="true" style={{ ...across, ...down }}>
      {version === 'earlier' && row.earlier !== undefined ? (
        <>
          <strong>{row.kind === 'activity' ? `${row.activityId} ${row.name}` : row.name}</strong>
          <span>Earlier version: {formatSpan(row.earlier.start, row.earlier.finish)}</span>
        </>
      ) : row.kind === 'activity' ? (
        <Activity row={row} />
      ) : (
        <>
          <strong>{row.name}</strong>
          <span>{row.code}</span>
          <span>{formatSpan(row.start, row.finish)}</span>
        </>
      )}
    </div>
  );
}

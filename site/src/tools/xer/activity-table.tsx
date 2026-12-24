import { Icon } from '../../ui/icon';
import { arrowInset, idInset } from './columns';
import type { TableColumn } from './columns';
import { formatDate, formatDateCell, formatDays, formatPercent } from './format';
import type { ActivityRow, BandRow, Row } from './protocol';
import { markCritical, rowAt, rowsArrived, select, selectedRow, showBar, toggleBand, view } from './store';

export interface ActivityTableProps {
  /** The table's own id: each row's id is this and the row's number. */
  id: string;
  columns: readonly TableColumn[];
  /** Height of the window the rows show through, in pixels. */
  bodyHeight: number;
  /** The first row to draw and one past the last. */
  first: number;
  end: number;
  /**
   * How many rows are drawn at the most. A row keeps the element of the row that was drawn this
   * many rows before it, which is the one that scrolls out as it scrolls in.
   */
  places: number;
  /** How far below the header the first row begins; negative when it is partly scrolled away. */
  firstRowTop: number;
}

/** The id of the element that shows a row, for the grid to name as the one that has the selection. */
export function rowElementId(tableId: string, row: number): string {
  return `${tableId}-row-${row}`;
}

function rowUnder(event: MouseEvent): number | undefined {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-row]') : null;
  return row?.dataset.row === undefined ? undefined : Number(row.dataset.row);
}

/**
 * A milestone has one date: P6 leaves the Finish of a start milestone empty, and the Start of a
 * finish milestone.
 */
function dateCells(row: ActivityRow): { start: string; finish: string } {
  return {
    start: row.shape === 'finishMilestone' ? '' : formatDateCell(row.start, row.startMark),
    finish: row.shape === 'startMilestone' ? '' : formatDateCell(row.finish, row.finishMark),
  };
}

function Band({ row }: { row: BandRow }) {
  return (
    <>
      <div
        class="grid-cell xer-band-title"
        role="gridcell"
        aria-colspan={4}
        title={`${row.name} (${row.code})`}
        style={{ paddingInlineStart: `${arrowInset(row.level)}rem` }}
      >
        <button
          type="button"
          class="xer-twist"
          tabIndex={-1}
          aria-label={row.collapsed ? `Show what is under ${row.name}` : `Hide what is under ${row.name}`}
          // The press must not take the focus from the table, where the arrow keys are listened for.
          onMouseDown={(event) => event.preventDefault()}
        >
          <Icon name={row.collapsed ? 'chevron-right' : 'chevron-down'} size={16} />
        </button>
        <span class="xer-band-name">{row.name}</span>
        <span class="xer-band-code">{row.code}</span>
      </div>
      <div class="grid-cell" role="gridcell">
        {row.start === null ? '' : formatDate(row.start)}
      </div>
      <div class="grid-cell" role="gridcell">
        {row.finish === null ? '' : formatDate(row.finish)}
      </div>
      <div class="grid-cell" role="gridcell" />
      <div class="grid-cell" role="gridcell" />
    </>
  );
}

function Activity({ row, marked }: { row: ActivityRow; marked: boolean }) {
  const { start, finish } = dateCells(row);
  return (
    <>
      <div class="grid-cell" role="gridcell" style={{ paddingInlineStart: `${idInset(row.level)}rem` }}>
        {row.activityId}
        {marked && <span class="sr-only"> (critical)</span>}
      </div>
      <div class="grid-cell" role="gridcell" title={row.name}>
        {row.name}
      </div>
      <div class="grid-cell" role="gridcell" data-align="end">
        {formatDays(row.originalDays)}
      </div>
      <div class="grid-cell" role="gridcell" data-align="end">
        {formatDays(row.remainingDays)}
      </div>
      <div class="grid-cell" role="gridcell">
        {start}
      </div>
      <div class="grid-cell" role="gridcell">
        {finish}
      </div>
      <div class="grid-cell" role="gridcell" data-align="end">
        {row.totalFloatDays === null ? '' : formatDays(row.totalFloatDays)}
      </div>
      <div class="grid-cell" role="gridcell" data-align="end">
        {formatPercent(row.percentComplete)}
      </div>
    </>
  );
}

function rowAttributes(row: Row | undefined, marked: boolean) {
  if (row === undefined) return { 'aria-busy': 'true' as const };
  if (row.kind === 'wbs') return { class: 'grid-row xer-band', 'aria-level': row.level + 1, 'aria-expanded': !row.collapsed };
  return { 'aria-level': row.level + 1, 'data-critical': marked ? '' : undefined };
}

/**
 * The activity table: P6's columns, WBS bands that open and close, and only the rows in view.
 * The pane around it scrolls it sideways; the view it belongs to decides which rows it draws.
 */
export function ActivityTable({ id, columns, bodyHeight, first, end, places, firstRowTop }: ActivityTableProps) {
  // Read for its own sake: the rows are not a signal, and this is what says that more have arrived.
  void rowsArrived.value;
  const chosen = selectedRow.value;
  const marking = markCritical.value;
  const count = Math.min(end, view.value.rowCount);

  const rows = [];
  for (let index = first; index < count; index++) {
    const row = rowAt(index);
    const marked = marking && row?.kind === 'activity' && row.critical;
    rows.push(
      <div
        key={index % places}
        id={rowElementId(id, index)}
        class="grid-row"
        role="row"
        data-row={index}
        aria-rowindex={index + 2}
        aria-selected={index === chosen}
        {...rowAttributes(row, marked)}
      >
        {row === undefined ? (
          // A row on its way from the worker: a mark where its ID and its name will be.
          columns.map((column, position) => (
            <div key={column.key} class="grid-cell" role="gridcell">
              {position < 2 && <span class="skeleton" />}
            </div>
          ))
        ) : row.kind === 'wbs' ? (
          <Band row={row} />
        ) : (
          <Activity row={row} marked={marked} />
        )}
      </div>,
    );
  }

  return (
    <>
      <div class="grid-head" role="row" aria-rowindex={1}>
        {columns.map((column) => (
          <div key={column.key} class="grid-cell" role="columnheader" data-align={column.align}>
            {column.header}
          </div>
        ))}
      </div>
      <div
        class="xer-rows"
        role="rowgroup"
        style={{ blockSize: `${bodyHeight}px` }}
        onClick={(event) => {
          const index = rowUnder(event);
          if (index === undefined) return;
          const row = rowAt(index);
          const onArrow = event.target instanceof Element && event.target.closest('.xer-twist') !== null;
          // Selected first: the request to open or close the band takes the selection with it,
          // to learn where the band is afterwards.
          select(index);
          if (onArrow && row?.kind === 'wbs') toggleBand(row);
          event.currentTarget.closest<HTMLElement>('[role="treegrid"]')?.focus({ preventScroll: true });
        }}
        onDblClick={(event) => {
          const index = rowUnder(event);
          if (index !== undefined) showBar(index);
        }}
      >
        <div class="grid-row" data-sizer="" aria-hidden="true">
          <div class="grid-cell">&nbsp;</div>
        </div>
        <div class="xer-sheet" role="presentation" style={{ translate: `0 ${firstRowTop}px` }}>
          {rows}
        </div>
      </div>
    </>
  );
}

import type { ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { canvasHeight, columnTracks, gridWindow, rowAfterKey, scrollTopToShow } from './grid-window';
import type { GridColumnWidth, GridMetrics } from './grid-window';
import './kit.css';

/** Rows drawn beyond each edge of the view, so that a quick scroll does not outrun the drawing. */
const OVERSCAN = 10;

export interface GridColumn<Row> {
  /** Names the column. Without a `cell` renderer it is also the property of the row that is shown. */
  key: string;
  header: string;
  /** Has the header read out and not drawn, for a column that anyone who sees it knows by what is in it. */
  headerUnseen?: boolean;
  /** In rem: a number for a fixed width, `{ min, grow }` for a column that shares the spare room. */
  width: GridColumnWidth;
  align?: 'start' | 'end';
  /** Sets the column in figures of one width, so that they line up. A column aligned to the end always is. */
  figures?: boolean;
  /** What the cell shows. Text is cut off with an ellipsis and shown whole as a tooltip. */
  cell?: (row: Row, index: number) => ComponentChildren;
}

interface GridCommon<Row> {
  /** Names the table for screen readers. */
  label: string;
  /** Said to a screen reader with the name: what the keys do here, beyond moving through the rows. */
  keys?: string;
  columns: readonly GridColumn<Row>[];
  /** The selected row, when the tool keeps track of it. Left out, the grid keeps it itself. */
  selected?: number | null;
  onSelect?: (index: number) => void;
  /** Enter on the selected row, or a double click on any row. */
  onActivate?: (index: number) => void;
  /** Shown, muted, in a cell that has nothing to show. */
  emptyText?: string;
  /** The most rows in view at a time, all of them whole; the rest are a scroll away. For a grid that sets its own height. */
  rowsInView?: number;
}

interface AllRows<Row> {
  rows: readonly Row[];
}

interface LazyRows<Row> {
  rowCount: number;
  /** The row at `index`, or undefined while it is being fetched: it is drawn as a placeholder. */
  row: (index: number) => Row | undefined;
  /**
   * Called when the rows about to be drawn change, with the first of them and one past the last,
   * so that they can be fetched.
   */
  onRange?: (start: number, end: number) => void;
}

/**
 * Rows come as an array, or one at a time from `row` for a table too large to hold whole. To show
 * a different table in the same place, give the grid another `key`: it then starts at the top.
 */
export type DataGridProps<Row> = GridCommon<Row> & (AllRows<Row> | LazyRows<Row>);

function ownText(row: unknown, key: string): string | undefined {
  if (typeof row !== 'object' || row === null) return undefined;
  const value = (row as Record<string, unknown>)[key];
  if (typeof value === 'string') return value;
  return typeof value === 'number' || typeof value === 'bigint' ? String(value) : undefined;
}

function rowUnder(event: MouseEvent): number | undefined {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-row]') : null;
  return row?.dataset.row === undefined ? undefined : Number(row.dataset.row);
}

/** What is measured of a grid once it is laid out. Lengths are CSS pixels. */
interface Box {
  headHeight: number;
  rowHeight: number;
  viewportHeight: number;
  /** The height a sideways scroll bar takes from the rows, where the browser draws one that does. */
  scrollBar: number;
}

const sameBox = (a: Box | null, b: Box): boolean =>
  a !== null &&
  a.headHeight === b.headHeight &&
  a.rowHeight === b.rowHeight &&
  a.viewportHeight === b.viewportHeight &&
  a.scrollBar === b.scrollBar;

/**
 * A table for up to a million rows that draws only the rows in view, and scrolls sideways inside its
 * own box when the columns are wider than it. It fills a parent that has a height. In one that has
 * none it is as tall as its rows, up to `rowsInView` of them or up to --grid-room, a length the
 * parent sets. One row can be selected, with the mouse or the arrow, page, Home and End keys.
 */
export function DataGrid<Row>(props: DataGridProps<Row>) {
  const { label, keys, columns, onSelect, onActivate, emptyText = '', rowsInView } = props;
  const rowCount = 'rows' in props ? props.rows.length : props.rowCount;
  const rowAt = (index: number): Row | undefined => ('rows' in props ? props.rows[index] : props.row(index));

  const id = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const sizer = useRef<HTMLDivElement>(null);
  // Unknown on the server and until the first layout, when the grid draws its header and no rows.
  const [box, setBox] = useState<Box | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [ownSelection, setOwnSelection] = useState<number | null>(null);

  /** Takes the grid's measure. One that is not displayed has none, and keeps the last it had for when it is shown again. */
  const measure = (): void => {
    if (scroller.current === null || head.current === null || sizer.current === null) return;
    const rowHeight = sizer.current.getBoundingClientRect().height;
    if (rowHeight === 0) return;
    const headHeight = head.current.getBoundingClientRect().height;
    const { clientHeight, offsetHeight } = scroller.current;
    const next: Box = {
      headHeight,
      rowHeight,
      viewportHeight: Math.max(0, clientHeight - headHeight),
      scrollBar: offsetHeight - clientHeight,
    };
    setBox((before) => (sameBox(before, next) ? before : next));
    setScrollTop(scroller.current.scrollTop);
  };

  // A grid that is as tall as its rows takes its height from what is drawn, so it is measured again
  // each time that changes. It settles before the browser paints.
  useLayoutEffect(measure, [box, rowCount]);

  useEffect(() => {
    let frame = 0;
    // In the next frame: a height that changed while the browser is still telling of the last change is an error in Safari.
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    if (scroller.current !== null) observer.observe(scroller.current);
    if (sizer.current !== null) observer.observe(sizer.current);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  const metrics: GridMetrics | null =
    box === null ? null : { rowCount, rowHeight: box.rowHeight, viewportHeight: box.viewportHeight };
  const view = metrics === null ? null : gridWindow(metrics, scrollTop, OVERSCAN);

  const chosen = props.selected === undefined ? ownSelection : props.selected;
  const selected = chosen !== null && chosen < rowCount ? chosen : null;
  const select = (index: number): void => {
    setOwnSelection(index);
    onSelect?.(index);
  };

  const onRange = useRef('rows' in props ? undefined : props.onRange);
  onRange.current = 'rows' in props ? undefined : props.onRange;
  const first = view?.first;
  const end = view?.end;
  useEffect(() => {
    if (first !== undefined && end !== undefined && end > first) onRange.current?.(first, end);
  }, [first, end, rowCount]);

  // A newly selected row is brought into view, whichever way it came to be selected.
  const shown = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (metrics === null || metrics.viewportHeight === 0 || scroller.current === null || selected === shown.current) return;
    shown.current = selected;
    if (selected === null) return;
    const target = scrollTopToShow(metrics, scroller.current.scrollTop, selected);
    if (target === scroller.current.scrollTop) return;
    scroller.current.scrollTop = target;
    setScrollTop(scroller.current.scrollTop);
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    // Keys pressed inside a control in a cell belong to that control.
    if (event.target !== event.currentTarget || metrics === null) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter') {
      if (selected !== null) onActivate?.(selected);
      return;
    }
    const next = rowAfterKey(event.key, selected, metrics, scrollTop);
    if (next === undefined) return;
    event.preventDefault();
    select(next);
  };

  const tracks = columnTracks(columns.map((column) => column.width));
  const room =
    box === null || rowsInView === undefined
      ? undefined
      : `${box.headHeight + rowsInView * box.rowHeight + box.scrollBar}px`;
  const rows = [];
  if (view !== null) {
    for (let index = view.first; index < view.end; index++) {
      const row = rowAt(index);
      rows.push(
        <div
          key={index}
          id={`${id}-${index}`}
          class="grid-row"
          role="row"
          data-row={index}
          aria-rowindex={index + 2}
          aria-selected={index === selected}
          aria-busy={row === undefined ? 'true' : undefined}
        >
          {columns.map((column) => {
            const align = column.align === 'end' ? 'end' : undefined;
            if (row === undefined) {
              return (
                <div key={column.key} class="grid-cell" role="gridcell" data-align={align}>
                  <span class="skeleton" />
                </div>
              );
            }
            const content = column.cell === undefined ? ownText(row, column.key) : column.cell(row, index);
            const empty = content === undefined || content === null || content === false || content === '';
            return (
              <div
                key={column.key}
                class="grid-cell"
                role="gridcell"
                data-align={align}
                data-figures={column.figures ? '' : undefined}
                data-empty={empty ? '' : undefined}
                title={typeof content === 'string' && !empty ? content : undefined}
              >
                {empty ? emptyText : content}
              </div>
            );
          })}
        </div>,
      );
    }
  }

  const selectedIsDrawn = selected !== null && view !== null && selected >= view.first && selected < view.end;

  return (
    <div class="focus-frame grid-frame">
      {keys !== undefined && (
        <p class="sr-only" id={`${id}-keys`}>
          {keys}
        </p>
      )}
      <div
        ref={scroller}
        class="grid scroll"
        role="grid"
        tabIndex={0}
        aria-label={label}
        aria-describedby={keys === undefined ? undefined : `${id}-keys`}
        aria-rowcount={rowCount + 1}
        aria-activedescendant={selectedIsDrawn ? `${id}-${selected}` : undefined}
        style={
          box === null
            ? undefined
            : { '--grid-template': tracks.template, '--grid-min-width': `${tracks.minWidth}rem`, '--grid-room': room }
        }
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        onKeyDown={onKeyDown}
      >
        <div ref={head} class="grid-head" role="row" aria-rowindex={1}>
          {columns.map((column) => (
            <div
              key={column.key}
              class="grid-cell"
              role="columnheader"
              data-align={column.align === 'end' ? 'end' : undefined}
            >
              {column.headerUnseen ? <span class="sr-only">{column.header}</span> : column.header}
            </div>
          ))}
        </div>
        <div
          class="grid-canvas"
          role="rowgroup"
          style={metrics === null ? undefined : { height: `${canvasHeight(metrics)}px` }}
          onClick={(event) => {
            const index = rowUnder(event);
            if (index !== undefined) select(index);
          }}
          onDblClick={(event) => {
            const index = rowUnder(event);
            if (index !== undefined) onActivate?.(index);
          }}
        >
          <div ref={sizer} class="grid-row" data-sizer="" aria-hidden="true">
            <div class="grid-cell">&nbsp;</div>
          </div>
          {view !== null && (
            <div class="grid-window" role="presentation" style={{ translate: `0 ${view.offset}px` }}>
              {rows}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

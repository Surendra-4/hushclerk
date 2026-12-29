import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button } from '../../ui/button';
import { EmptyState } from '../../ui/empty-state';
import { focusNext } from '../../ui/focus-next';
import { canvasHeight, columnTracks, gridWindow, rowAfterKey, scrollTopToShow } from '../../ui/grid-window';
import type { GridMetrics } from '../../ui/grid-window';
import { ActivityTable, rowElementId } from './activity-table';
import { clampTableWidth, nextTableWidth, startingTableWidth, tableColumns } from './columns';
import { GanttChart } from './gantt-chart';
import type { ChartApi } from './gantt-chart';
import {
  attachView,
  clearFilter,
  criticalOnly,
  filtering,
  mayFocusSchedule,
  project,
  rowAt,
  search,
  select,
  selectedRow,
  showRows,
  statuses,
  toggleBand,
  view,
} from './store';
import { noMatchSentence } from './words';

/** Rows drawn beyond each edge of the view, so that a quick scroll does not outrun the drawing. */
const OVERSCAN = 8;
/** Rows fetched beyond each end of the rows drawn. */
const FETCH_AHEAD = 64;
/** How far one press of an arrow key moves the divider, in pixels. */
const DIVIDER_STEP = 24;
/** How far the pointer travels on the divider before it is taken for a drag and not a press. A finger is never quite still. */
const DIVIDER_SLACK = 4;
/** The keys that open and close the selected band, as they do in a tree. */
const BAND_KEYS = ['ArrowLeft', 'ArrowRight', 'Enter', ' '];

/** What is measured of the view once it is laid out. Lengths are CSS pixels. */
interface Measured {
  /** Width of the whole view: both panes and the divider. */
  width: number;
  dividerWidth: number;
  rowHeight: number;
  headHeight: number;
  /** Height of the view, which is the height of the stage. */
  stageHeight: number;
  /** Height of the window the rows show through: the stage less the header and the panes' scrollbars. */
  bodyHeight: number;
  /** The size of the page's text, which the columns' widths are counted in. */
  rem: number;
}

const sameMeasure = (a: Measured | null, b: Measured | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.width === b.width &&
    a.dividerWidth === b.dividerWidth &&
    a.rowHeight === b.rowHeight &&
    a.headHeight === b.headHeight &&
    a.stageHeight === b.stageHeight &&
    a.bodyHeight === b.bodyHeight &&
    a.rem === b.rem);

/**
 * The activity table and the Gantt chart, side by side in one scroll box. Scrolling moves an
 * empty extent as tall as all the rows; the two panes stay in view over it and draw the rows that
 * belong at that position from the same numbers, which keeps every bar level with its row.
 */
export function ScheduleView() {
  const id = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const divider = useRef<HTMLDivElement>(null);
  const chart = useRef<ChartApi | null>(null);
  const dividerDrag = useRef<{ pointer: number; startX: number; startWidth: number } | null>(null);
  /** True from a drag of the divider until the next press on it, so that the click which ends a drag moves it no further. */
  const dividerDragged = useRef(false);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  /** The table pane's width once the visitor has moved the divider; until then it follows the view. */
  const [chosenWidth, setChosenWidth] = useState<number | null>(null);
  /** True while the view is worked with the keyboard: the selected row's bar is then described. */
  const [keyboard, setKeyboard] = useState(false);

  const shown = project.value;
  const { rowCount, viewId } = view.value;
  const chosen = selectedRow.value;
  const columns = useMemo(() => tableColumns(shown?.depth ?? 1, shown?.longestId ?? 0), [shown?.depth, shown?.longestId]);
  const tracks = columnTracks(columns.map((column) => column.width));

  useLayoutEffect(() => {
    const measure = (): void => {
      const sizer = table.current?.querySelector<HTMLElement>('[data-sizer]') ?? null;
      const head = table.current?.querySelector<HTMLElement>('.grid-head') ?? null;
      if (scroller.current === null || table.current === null || divider.current === null) return;
      if (sizer === null || head === null) return;
      const headHeight = head.getBoundingClientRect().height;
      const next: Measured = {
        width: scroller.current.clientWidth,
        dividerWidth: divider.current.offsetWidth,
        rowHeight: sizer.getBoundingClientRect().height,
        headHeight,
        stageHeight: scroller.current.clientHeight,
        // Both panes always show a sideways scrollbar, so both lose the same height to it.
        bodyHeight: table.current.clientHeight - headHeight,
        rem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      };
      // Without a size (the view is not displayed) there is nothing to draw rows into yet.
      const usable = next.rowHeight > 0 && next.bodyHeight > 0 && next.width > 0 ? next : null;
      setMeasured((before) => (sameMeasure(before, usable) ? before : usable));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (scroller.current !== null) observer.observe(scroller.current);
    if (table.current !== null) observer.observe(table.current);
    return () => observer.disconnect();
  }, []);

  const metrics: GridMetrics | null =
    measured === null ? null : { rowCount, rowHeight: measured.rowHeight, viewportHeight: measured.bodyHeight };
  const metricsNow = useRef(metrics);
  metricsNow.current = metrics;

  const rows = metrics === null ? null : gridWindow(metrics, scrollTop, OVERSCAN);
  const first = rows?.first ?? 0;
  // The same number of rows is drawn wherever the view is scrolled, one more than ever shows at
  // once. A row that scrolls out then leaves its place to the one that scrolls in, and the table
  // moves one row's elements instead of making new ones.
  const drawn = metrics === null ? 0 : Math.ceil(metrics.viewportHeight / metrics.rowHeight) + 2 * OVERSCAN + 1;
  const end = Math.min(rowCount, first + drawn);
  // Where the first drawn row begins below the header. The window's offset is counted from the top
  // of all the rows; taking off how far they are scrolled leaves the distance within the view. It
  // is put on a whole device pixel, so that the table's rows and the canvas agree to the pixel.
  const furthest = metrics === null ? 0 : Math.max(0, canvasHeight(metrics) - metrics.viewportHeight);
  const scrolled = Math.min(Math.max(scrollTop, 0), furthest);
  const firstRowTop = rows === null ? 0 : Math.round((rows.offset - scrolled) * devicePixelRatio) / devicePixelRatio;

  // Asked for before the frame is painted, and a little beyond the rows drawn, so that rows are
  // on their way before a steady scroll reaches them.
  useLayoutEffect(() => {
    if (end > first) showRows(first, end, FETCH_AHEAD);
  }, [first, end, viewId]);

  // The rest of the screen reaches the view through the store: a list that jumps to an activity,
  // the zoom buttons above the chart.
  useEffect(() => {
    const scrollTo = (top: number): void => {
      if (scroller.current === null) return;
      scroller.current.scrollTop = top;
      setScrollTop(scroller.current.scrollTop);
    };
    attachView({
      scrollToTop: () => scrollTo(0),
      showRow: (row) => {
        if (scroller.current !== null && metricsNow.current !== null) {
          scrollTo(scrollTopToShow(metricsNow.current, scroller.current.scrollTop, row));
        }
      },
      showBar: (row) => chart.current?.showBar(row),
      zoomBy: (factor) => chart.current?.zoomBy(factor),
      fit: () => chart.current?.fit(),
    });
    return () => attachView(null);
  }, []);

  // The drop panel that had the focus is gone by now. The schedule takes it, so that the arrow
  // keys work at once and a screen reader says where the visitor has landed, unless they have gone on.
  useEffect(() => {
    if (mayFocusSchedule()) table.current?.focus({ preventScroll: true });
  }, []);

  // A newly selected row is brought into view, whichever way it came to be selected.
  const shownSelection = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (metrics === null || scroller.current === null || chosen === shownSelection.current) return;
    shownSelection.current = chosen;
    if (chosen === null) return;
    const target = scrollTopToShow(metrics, scroller.current.scrollTop, chosen);
    if (target === scroller.current.scrollTop) return;
    scroller.current.scrollTop = target;
    setScrollTop(scroller.current.scrollTop);
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    // Keys pressed on the divider belong to the divider.
    if (event.target !== event.currentTarget || metrics === null) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      // Takes away the note on the selected row's bar, which lies over other rows, until the next key.
      setKeyboard(false);
      return;
    }
    const row = chosen === null ? undefined : rowAt(chosen);
    if (row?.kind === 'wbs' && BAND_KEYS.includes(event.key)) {
      // Left closes a band and right opens it; Enter and Space do whichever applies.
      const collapse = event.key === 'ArrowLeft' ? true : event.key === 'ArrowRight' ? false : !row.collapsed;
      event.preventDefault();
      setKeyboard(true);
      if (collapse !== row.collapsed) toggleBand(row);
      return;
    }
    if (chosen !== null && event.key === 'Enter') {
      event.preventDefault();
      chart.current?.showBar(chosen);
      return;
    }
    const next = rowAfterKey(event.key, chosen, metrics, scrollTop);
    if (next === undefined) return;
    event.preventDefault();
    setKeyboard(true);
    select(next);
  };

  const tableWidth =
    measured === null
      ? null
      : clampTableWidth(
          chosenWidth ?? startingTableWidth(columns, measured.width, measured.rem),
          measured.width,
          measured.dividerWidth,
        );

  const moveDivider = (to: number): void => {
    if (measured !== null) setChosenWidth(clampTableWidth(to, measured.width, measured.dividerWidth));
  };

  const selectedIsDrawn = chosen !== null && chosen >= first && chosen < end;
  // As tall as the header and all the rows, and the panes' scrollbars under them.
  const extentHeight =
    metrics === null || measured === null ? undefined : canvasHeight(metrics) + measured.stageHeight - measured.bodyHeight;

  return (
    <div class="focus-frame workspace-panes">
      <p class="sr-only" id={`${id}-keys`}>
        In this table the arrow keys move from row to row. On a band the left arrow closes it and the right arrow opens
        it. On an activity Enter brings its bar into view.
      </p>
      <div
        ref={scroller}
        class="xer-view"
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        onPointerDown={() => setKeyboard(false)}
        onClick={(event) => {
          // Wherever in the view the visitor clicks, the arrow keys go on from there.
          if (!divider.current?.contains(event.target as Node)) table.current?.focus({ preventScroll: true });
        }}
      >
        <div class="xer-extent" style={extentHeight === undefined ? undefined : { blockSize: `${extentHeight}px` }}>
          <div class="xer-stage" style={tableWidth === null ? undefined : { '--xer-table-width': `${tableWidth}px` }}>
            <div
              ref={table}
              class="grid workspace-table xer-table"
              role="treegrid"
              tabIndex={0}
              aria-label="Activities"
              aria-describedby={`${id}-keys`}
              aria-rowcount={rowCount + 1}
              aria-colcount={columns.length}
              aria-activedescendant={selectedIsDrawn ? rowElementId(id, chosen) : undefined}
              data-rings-frame=""
              style={{ '--grid-template': tracks.template, '--grid-min-width': `${tracks.minWidth}rem` }}
              onKeyDown={onKeyDown}
              onFocus={(event) => {
                if (event.target === event.currentTarget && event.currentTarget.matches(':focus-visible')) setKeyboard(true);
              }}
              onBlur={() => setKeyboard(false)}
            >
              <ActivityTable
                id={id}
                columns={columns}
                bodyHeight={measured?.bodyHeight ?? 0}
                first={first}
                end={end}
                places={drawn}
                firstRowTop={firstRowTop}
              />
            </div>
            <div
              ref={divider}
              class="xer-divider"
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Width of the table"
              aria-valuemin={0}
              aria-valuemax={measured === null ? undefined : Math.round(measured.width)}
              aria-valuenow={tableWidth === null ? undefined : Math.round(tableWidth)}
              onPointerDown={(event) => {
                if (tableWidth === null) return;
                dividerDrag.current = { pointer: event.pointerId, startX: event.clientX, startWidth: tableWidth };
                dividerDragged.current = false;
                event.currentTarget.setPointerCapture(event.pointerId);
                event.currentTarget.dataset.dragging = '';
              }}
              onPointerMove={(event) => {
                const held = dividerDrag.current;
                if (held === null || held.pointer !== event.pointerId) return;
                const by = event.clientX - held.startX;
                dividerDragged.current ||= Math.abs(by) >= DIVIDER_SLACK;
                if (dividerDragged.current) moveDivider(held.startWidth + by);
              }}
              onPointerUp={(event) => {
                dividerDrag.current = null;
                delete event.currentTarget.dataset.dragging;
              }}
              // Not as the finger is lifted: the divider would be gone by the click, which would choose a row there.
              onClick={() => {
                if (dividerDragged.current || tableWidth === null || measured === null) return;
                setChosenWidth(nextTableWidth(tableWidth, measured.width, measured.dividerWidth));
              }}
              onPointerCancel={(event) => {
                dividerDrag.current = null;
                delete event.currentTarget.dataset.dragging;
              }}
              onKeyDown={(event) => {
                if (tableWidth === null || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                event.preventDefault();
                moveDivider(tableWidth + (event.key === 'ArrowLeft' ? -DIVIDER_STEP : DIVIDER_STEP));
              }}
            />
            <div class="focus-frame xer-chart-box">
              {measured !== null && (
                <GanttChart
                  rowHeight={measured.rowHeight}
                  headHeight={measured.headHeight}
                  bodyHeight={measured.bodyHeight}
                  first={first}
                  end={end}
                  firstRowTop={firstRowTop}
                  describedRow={keyboard ? chosen : null}
                  api={chart}
                />
              )}
            </div>
            {rowCount === 0 && filtering.value && (
              <div class="xer-empty">
                <EmptyState
                  icon="search"
                  title="No activity matches"
                  text={noMatchSentence(search.value, statuses.value.length, criticalOnly.value)}
                >
                  <Button
                    onClick={() => {
                      clearFilter();
                      focusNext(() => table.current);
                    }}
                  >
                    Show every activity
                  </Button>
                </EmptyState>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

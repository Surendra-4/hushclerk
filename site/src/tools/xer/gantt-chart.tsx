import { useSignal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { drawChart, markAt } from './chart-draw';
import type { ChartFont, ChartFrame, ChartPalette } from './chart-draw';
import { extentOf, marksOf } from './chart-marks';
import { readFont, readPalette } from './chart-palette';
import { ChartTip } from './chart-tip';
import type { Tip } from './chart-tip';
import { comparison, markCritical, project, rowAt, rowsArrived, select, selectedRow, view, zoom } from './store';
import { MS_PER_DAY, clampZoom, fitPxPerDay, scrollAfterZoom, timelineSpan } from './time-scale';
import type { TimeScale, TimeSpan } from './time-scale';

/** How far the pointer travels with the button down before it is taken for a drag and not a click. */
const DRAG_THRESHOLD = 4;
/** How much of the chart's width is left before a bar that was scrolled to. */
const BAR_LEAD = 0.15;
/** How long a note stays once the pointer has left its bar, in milliseconds: time to move onto the note. */
const NOTE_LINGERS = 300;
/** The most one turn of the wheel changes the zoom, as a difference of logarithms. */
const WHEEL_ZOOM_LIMIT = 0.3;

/** What the rest of the screen can ask of the chart. */
export interface ChartApi {
  /** Scrolls sideways so that the bar of a row is in view. */
  showBar(row: number): void;
  /** Makes a day `factor` times as wide, about the middle of the chart. */
  zoomBy(factor: number): void;
  /** Shows the whole schedule in the width of the chart. */
  fit(): void;
}

export interface GanttChartProps {
  rowHeight: number;
  /** Height of the time scale, which is the height of the table's header. */
  headHeight: number;
  /** Height of the window the rows show through. */
  bodyHeight: number;
  /** The first row to draw and one past the last. */
  first: number;
  end: number;
  /** How far below the time scale the first row begins. */
  firstRowTop: number;
  /** The row whose bar is described as if the pointer were on it: the selected row, while the view has the keyboard. */
  describedRow: number | null;
  api: RefObject<ChartApi | null>;
}

/**
 * The Gantt chart: a canvas that stays in view and draws the rows the table shows, over an empty
 * extent as wide as the whole schedule, which is what the pane scrolls sideways. It fills the
 * box it is put in, and places the note that describes a bar within that box.
 */
export function GanttChart(props: GanttChartProps) {
  const { rowHeight, headHeight, bodyHeight, first, end, firstRowTop, describedRow, api } = props;
  const pane = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const extent = useRef<HTMLDivElement>(null);
  const look = useRef<{ palette: ChartPalette; font: ChartFont } | null>(null);
  /** The width of a day, and whether it is the one at which the whole schedule is in view. */
  const day = useRef({ px: 0, fitted: true });
  const frame = useRef<ChartFrame | null>(null);
  const requested = useRef(0);
  const held = useRef<{ pointer: number; startX: number; startScroll: number } | null>(null);
  /** True from a drag until the next press, so that the click which ends a drag selects nothing. */
  const dragged = useRef(false);
  /** The pane's width and how far it is scrolled: kept as state so that a change draws the chart again. */
  const [box, setBox] = useState({ width: 0, scrollLeft: 0 });
  const pointed = useSignal<Tip | null>(null);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Describes a bar, or nothing, from now on. */
  const point = (tip: Tip | null): void => {
    clearTimeout(leaving.current);
    leaving.current = undefined;
    pointed.value = tip;
  };
  /** The pointer has left the bar, and may be on its way to the note. */
  const pointAway = (): void => {
    if (pointed.value !== null) leaving.current ??= setTimeout(() => point(null), NOTE_LINGERS);
  };

  const shown = project.value;
  const compared = comparison.value;
  const earlier = compared.kind === 'done' ? compared.summary : null;
  const span = useMemo<TimeSpan | null>(
    () =>
      shown === null
        ? null
        : timelineSpan([shown.start, shown.finish, shown.dataDate, earlier?.earlierStart ?? null, earlier?.earlierFinish ?? null]),
    [shown, earlier],
  );

  // The pane is there only for a schedule that has dates; what is attached to it waits for it.
  const drawable = span !== null;

  // Everything a frame is drawn from, as of this render: a frame is drawn a little later than it is asked for.
  const now = {
    span,
    props,
    dataDate: shown?.dataDate ?? null,
    selected: selectedRow.value,
    critical: markCritical.value,
    comparing: earlier !== null,
  };
  const latest = useRef(now);
  latest.current = now;
  // Read for their own sake: a frame shows the rows, and has to be drawn again when more arrive or the view changes.
  void rowsArrived.value;
  void view.value;

  /** The time scale with its origin at the left edge of the pane. */
  const scaleNow = (): TimeScale | null => {
    const current = latest.current.span;
    if (pane.current === null || current === null || day.current.px <= 0) return null;
    return { origin: current.start + (pane.current.scrollLeft / day.current.px) * MS_PER_DAY, pxPerDay: day.current.px };
  };

  const draw = (): void => {
    const scale = scaleNow();
    const surface = canvas.current;
    if (scale === null || surface === null || pane.current === null || look.current === null) return;
    const { props: at, dataDate, selected, critical, comparing } = latest.current;
    const width = pane.current.clientWidth;
    const height = at.headHeight + at.bodyHeight;
    const ratio = devicePixelRatio;
    if (surface.width !== Math.round(width * ratio) || surface.height !== Math.round(height * ratio)) {
      surface.width = Math.round(width * ratio);
      surface.height = Math.round(height * ratio);
      surface.style.inlineSize = `${width}px`;
      surface.style.blockSize = `${height}px`;
    }
    const context = surface.getContext('2d');
    if (context === null) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    frame.current = {
      width,
      height,
      headHeight: at.headHeight,
      rowHeight: at.rowHeight,
      scale,
      firstRow: at.first,
      endRow: Math.min(at.end, view.peek().rowCount),
      firstRowTop: at.firstRowTop,
      rowAt,
      selectedRow: selected,
      dataDate,
      markCritical: critical,
      comparing,
    };
    drawChart(context, frame.current, look.current.palette, look.current.font);
  };

  const drawSoon = (): void => {
    if (requested.current !== 0) return;
    requested.current = requestAnimationFrame(() => {
      requested.current = 0;
      draw();
    });
  };

  /** Sets the width of a day, keeping the time `anchor` pixels from the pane's left edge where it is. */
  const setDayWidth = (wanted: number, anchor: number): void => {
    const current = latest.current.span;
    if (pane.current === null || extent.current === null || current === null) return;
    const width = pane.current.clientWidth;
    const fit = fitPxPerDay(current, width);
    const px = clampZoom(wanted, fit);
    const scrollLeft = day.current.px > 0 ? scrollAfterZoom(pane.current.scrollLeft, anchor, day.current.px, px) : 0;
    day.current = { px, fitted: px === fit };
    // At the fit the extent is the pane's own width, to the pixel, so that nothing scrolls.
    extent.current.style.inlineSize = px === fit ? '100%' : `${((current.end - current.start) / MS_PER_DAY) * px}px`;
    pane.current.scrollLeft = scrollLeft;
    zoom.value = { pxPerDay: px, fit };
    point(null);
    setBox({ width, scrollLeft: pane.current.scrollLeft });
    drawSoon();
  };

  const fit = (): void => {
    day.current = { px: 0, fitted: true };
    setDayWidth(0, 0);
  };

  api.current = {
    fit,
    zoomBy: (factor) => setDayWidth(day.current.px * factor, box.width / 2),
    showBar: (index) => {
      const row = rowAt(index);
      const current = latest.current.span;
      if (pane.current === null || row === undefined || current === null) return;
      const bar = extentOf(marksOf(row, { origin: current.start, pxPerDay: day.current.px }), 0);
      if (bar === null) return;
      const left = pane.current.scrollLeft;
      if (bar.x >= left && bar.x + bar.width <= left + box.width) return;
      pane.current.scrollLeft = bar.x - box.width * BAR_LEAD;
    },
  };

  // The colours and the font come from the stylesheet, once; the text needs its font to have arrived.
  useEffect(() => {
    if (pane.current === null || canvas.current === null) return;
    look.current = { palette: readPalette(pane.current), font: readFont(canvas.current) };
    drawSoon();
    void document.fonts.ready.then(drawSoon);
    return () => {
      cancelAnimationFrame(requested.current);
      requested.current = 0;
    };
  }, [drawable]);

  // A pane that changes width keeps the whole schedule in view if it had it, and its zoom otherwise.
  useEffect(() => {
    if (pane.current === null) return;
    const observer = new ResizeObserver(() => {
      if (day.current.fitted) fit();
      else setDayWidth(day.current.px, 0);
    });
    observer.observe(pane.current);
    return () => observer.disconnect();
  }, [drawable]);

  // Another project, or another span of dates for the same one, starts from the whole schedule in view.
  useLayoutEffect(fit, [span?.start, span?.end]);

  useLayoutEffect(drawSoon);

  // Pinching, or the wheel with Ctrl held, zooms about the pointer. The listener has to be able to
  // stop the browser from zooming the whole page, which a listener added by an attribute may not.
  useEffect(() => {
    const scroller = pane.current;
    if (scroller === null) return;
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const change = Math.min(Math.max(-event.deltaY * 0.01, -WHEEL_ZOOM_LIMIT), WHEEL_ZOOM_LIMIT);
      setDayWidth(day.current.px * Math.exp(change), event.clientX - scroller.getBoundingClientRect().left);
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [drawable]);

  // The note lies over the rows beside its bar: Escape takes it away, for whoever wants to read those.
  useEffect(() => {
    const onKeyDown = ({ key }: KeyboardEvent): void => {
      if (key === 'Escape') point(null);
    };
    addEventListener('keydown', onKeyDown);
    return () => {
      removeEventListener('keydown', onKeyDown);
      clearTimeout(leaving.current);
    };
  }, []);

  // The rows have moved under it. Where the pointer is on a bar, the browser says so again and the note is back.
  useLayoutEffect(() => point(null), [first, firstRowTop]);

  const rowTopOf = (index: number): number => headHeight + firstRowTop + (index - first) * rowHeight;

  /** The mark under a point of the canvas, to be described there. */
  const describeAt = (x: number, y: number): Tip | null => {
    const hit = frame.current === null ? null : markAt(frame.current, x, y);
    const row = hit === null ? undefined : rowAt(hit.row);
    return hit === null || row === undefined ? null : { row, version: hit.version, x, rowTop: rowTopOf(hit.row) };
  };

  const rowUnder = (y: number): number | null => {
    const index = first + Math.floor((y - headHeight - firstRowTop) / rowHeight);
    return y >= headHeight && index >= first && index < Math.min(end, view.peek().rowCount) ? index : null;
  };

  /** The bar of the row the keyboard is on, described where the bar begins. */
  const describeRow = (index: number): Tip | null => {
    const row = rowAt(index);
    const scale = scaleNow();
    if (row === undefined || scale === null || index < first || index >= end) return null;
    const bar = extentOf(marksOf(row, scale), 0);
    if (bar === null) return null;
    return { row, version: 'current', x: Math.min(Math.max(bar.x, 0), box.width), rowTop: rowTopOf(index) };
  };

  // It can be scrolled with the arrow keys where there is something to scroll.
  const zoomedIn = zoom.value !== null && zoom.value.pxPerDay > zoom.value.fit;

  if (!drawable) return <p class="xer-chart-none">No activity in this project has dates to draw.</p>;

  return (
    <>
      <div
        ref={pane}
        class="xer-chart"
        role="region"
        aria-label="Chart"
        tabIndex={zoomedIn ? 0 : -1}
        onScroll={(event) => {
          point(null);
          setBox({ width: event.currentTarget.clientWidth, scrollLeft: event.currentTarget.scrollLeft });
        }}
      >
        <canvas
          ref={canvas}
          class="xer-canvas"
          role="img"
          aria-label="Gantt chart of the activities in the table"
          onPointerDown={(event) => {
            dragged.current = false;
            if (event.pointerType !== 'mouse' || event.button !== 0 || pane.current === null) return;
            held.current = { pointer: event.pointerId, startX: event.clientX, startScroll: pane.current.scrollLeft };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const hold = held.current;
            if (hold === null || hold.pointer !== event.pointerId) {
              if (event.pointerType !== 'mouse') return;
              const tip = describeAt(event.offsetX, event.offsetY);
              if (tip === null) pointAway();
              else point(tip);
              return;
            }
            const moved = event.clientX - hold.startX;
            if (!dragged.current && Math.abs(moved) < DRAG_THRESHOLD) return;
            dragged.current = true;
            event.currentTarget.dataset.dragging = '';
            if (pane.current !== null) pane.current.scrollLeft = hold.startScroll - moved;
          }}
          onPointerUp={(event) => {
            held.current = null;
            delete event.currentTarget.dataset.dragging;
          }}
          onPointerCancel={(event) => {
            held.current = null;
            delete event.currentTarget.dataset.dragging;
          }}
          onPointerLeave={() => {
            if (held.current === null) pointAway();
          }}
          onClick={(event) => {
            if (dragged.current) return;
            const index = rowUnder(event.offsetY);
            if (index === null) return;
            select(index);
            // A finger cannot point without pressing, so a tap also describes the bar it lands on.
            point(describeAt(event.offsetX, event.offsetY));
          }}
        />
        <div ref={extent} class="xer-timeline" />
      </div>
      <ChartTip
        pointed={pointed}
        onEnter={() => point(pointed.value)}
        onLeave={pointAway}
        fallback={describedRow === null ? null : describeRow(describedRow)}
        width={box.width}
        height={headHeight + bodyHeight}
        rowHeight={rowHeight}
      />
    </>
  );
}

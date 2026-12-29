/**
 * The chart of visitors and page views: one column for each day, hour or minute. A column is as high as its page
 * views, and its solid lower part is its visitors, who are never more than the views. Pointing at a column, or
 * walking through them with the arrow keys, names it and gives both figures; the table below the chart has them all.
 */
import { el, svg } from './dom.js';
import { number, plural, short, ticks } from './format.js';

/** @typedef {{ at: string, visitors: number, views: number }} Column */

/**
 * What the chart is given: its columns; what a column is called where it is named, and on the axis; what the
 * chart shows, for a screen reader; and what is said over a chart with nothing in it.
 * @typedef {{ columns: Column[], name: (at: string) => string, tick: (at: string) => string, about: string, empty: string }} Shown
 */

const HEIGHT = 224;
const BOTTOM = 22;
const TOP = 10;
/** Room for one label of the time axis. */
const LABEL = 60;
/** The parts of a column are parted by this much of the page's ground. */
const GAP = 2;

/** A column with round top corners that stands on a straight foot. */
/** @param {number} x @param {number} top @param {number} width @param {number} bottom @param {number} radius */
function column(x, top, width, bottom, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, bottom - top));
  return `M${x} ${bottom}V${top + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${bottom}z`;
}

/**
 * @param {HTMLElement} box the element the chart is drawn in, which takes the keyboard
 * @param {HTMLElement} said a live region for what the arrow keys reach
 */
export function chart(box, said) {
  /** @type {Shown | undefined} */
  let shown;
  /** The column that is pointed at, by the moment it starts, so that it stays the one as the chart moves along. */
  let chosen = /** @type {string | null} */ (null);
  const tip = el('div', { class: 'tip', 'aria-hidden': 'true' });
  tip.hidden = true;
  let geometry = { left: 0, slot: 1, width: 0, mark: /** @type {SVGRectElement | null} */ (null) };

  const index = () => shown?.columns.findIndex(({ at }) => at === chosen) ?? -1;

  function point() {
    const i = index();
    const picked = shown?.columns[i];
    geometry.mark?.setAttribute('visibility', picked ? 'visible' : 'hidden');
    tip.hidden = !picked;
    if (!shown || !picked) return;
    geometry.mark?.setAttribute('x', String(geometry.left + i * geometry.slot));
    tip.replaceChildren(
      el('p', { class: 'tip-name' }, shown.name(picked.at)),
      el('p', {}, el('strong', {}, number(picked.visitors)), picked.visitors === 1 ? ' visitor' : ' visitors'),
      el('p', {}, el('strong', {}, number(picked.views)), picked.views === 1 ? ' page view' : ' page views'),
    );
    const middle = geometry.left + (i + 0.5) * geometry.slot;
    // Beside the column, on whichever side has the room.
    const x = middle + 12 + tip.offsetWidth <= geometry.width ? middle + 12 : middle - 12 - tip.offsetWidth;
    tip.style.left = `${Math.max(0, x)}px`;
  }

  function draw() {
    if (!shown) return;
    const { columns } = shown;
    const width = box.clientWidth;
    // Out of sight: nothing can be measured, and it is drawn when it has a width again.
    if (width === 0) {
      geometry.width = 0;
      return;
    }
    const highest = Math.max(0, ...columns.map(({ views }) => views));
    const lines = ticks(highest);
    const top = lines[lines.length - 1];
    const left = 10 + Math.max(...lines.map((line) => short(line).length)) * 7;
    const plot = width - left - 4;
    const slot = plot / columns.length;
    const thick = Math.max(1, Math.min(24, slot - GAP, slot * 0.8));
    const base = HEIGHT - BOTTOM;
    const y = (/** @type {number} */ value) => base - (value / top) * (base - TOP);

    const root = svg('svg', { width, height: HEIGHT, 'aria-hidden': 'true', focusable: 'false' });
    for (const line of lines) {
      root.append(svg('line', { class: line === 0 ? 'axis' : 'grid', x1: left, x2: width - 4, y1: y(line), y2: y(line) }));
      const label = svg('text', { class: 'tick', x: left - 6, y: y(line) + 4, 'text-anchor': 'end' });
      label.textContent = short(line);
      root.append(label);
    }
    const mark = /** @type {SVGRectElement} */ (svg('rect', { class: 'chosen', y: TOP, width: slot, height: base - TOP, visibility: 'hidden' }));
    root.append(mark);

    // A column with something in it is never too low to see.
    const height = (/** @type {number} */ value) => (value === 0 ? 0 : Math.max(2, base - y(value)));
    columns.forEach(({ visitors, views }, i) => {
      const x = left + i * slot + (slot - thick) / 2;
      const all = height(views);
      const solid = Math.min(height(visitors), all);
      const rest = all - solid;
      if (rest > 0) {
        const foot = solid > 0 && rest > GAP + 1 ? base - solid - GAP : base - solid;
        root.append(svg('path', { class: 'views', d: column(x, base - all, thick, foot, 4) }));
      }
      if (solid > 0) root.append(svg('path', { class: 'visitors', d: column(x, base - solid, thick, base, rest > 0 ? 0 : 4) }));
    });

    // Labels from the newest column backwards, as many as have room.
    const step = Math.max(1, Math.ceil(columns.length / Math.max(1, Math.floor(plot / LABEL))));
    for (let i = columns.length - 1; i >= 0; i -= step) {
      const x = left + (i + 0.5) * slot;
      const anchor = x + LABEL / 2 > width ? 'end' : x - LABEL / 2 < 0 ? 'start' : 'middle';
      const label = svg('text', { class: 'tick', x: anchor === 'end' ? width - 2 : x, y: HEIGHT - 6, 'text-anchor': anchor });
      label.textContent = shown.tick(columns[i].at);
      root.append(label);
    }

    const nothing = highest === 0 ? [el('p', { class: 'nothing' }, shown.empty)] : [];
    geometry = { left, slot, width, mark };
    box.replaceChildren(root, tip, ...nothing);
    point();
  }

  /** @param {number} i @param {boolean} aloud */
  function choose(i, aloud) {
    const picked = shown?.columns[i];
    chosen = picked?.at ?? null;
    point();
    if (aloud) said.textContent = shown && picked ? `${shown.name(picked.at)}: ${plural(picked.visitors, 'visitor')}, ${plural(picked.views, 'page view')}` : '';
  }

  box.addEventListener('pointermove', (event) => {
    const x = event.clientX - box.getBoundingClientRect().left - geometry.left;
    const i = Math.floor(x / geometry.slot);
    choose(shown && x >= 0 && i < shown.columns.length ? i : -1, false);
  });
  box.addEventListener('pointerleave', () => {
    if (document.activeElement !== box) choose(-1, false);
  });
  box.addEventListener('blur', () => choose(-1, true));
  box.addEventListener('keydown', (event) => {
    if (!shown) return;
    const last = shown.columns.length - 1;
    const at = index();
    const to = {
      ArrowLeft: at < 0 ? last : Math.max(0, at - 1),
      ArrowRight: at < 0 ? last : Math.min(last, at + 1),
      Home: 0,
      End: last,
      Escape: -1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    choose(to, true);
  });
  // Only a new width calls for drawing again: the observer's first report would otherwise replace what stands.
  new ResizeObserver(() => {
    if (box.clientWidth !== geometry.width) draw();
  }).observe(box);

  return {
    /** @param {Shown} next */
    show(next) {
      shown = next;
      box.setAttribute('aria-label', `${next.about} Use the left and right arrow keys to read one column at a time.`);
      draw();
    },
  };
}

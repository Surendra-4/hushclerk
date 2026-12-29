/**
 * A list of what was counted, most visitors first: a table, so that every figure is written out and a screen
 * reader gets it, with a bar under each name that is as long as its visitors are many beside the most of the list.
 */
import { el } from './dom.js';
import { number } from './format.js';

/**
 * @template {{ visitors: number, views: number }} T
 * @param {HTMLElement} table
 * @param {{ rows: T[], heading: string, name: (row: T) => (Node | string)[], empty: string, most?: number, more?: boolean }} of
 *   `more`: there are rows beyond these, which the list then says
 */
export function ranked(table, { rows, heading, name, empty, most = Math.max(1, ...rows.map(({ visitors }) => visitors)), more = false }) {
  const head = el(
    'thead',
    {},
    el('tr', {}, el('th', { scope: 'col' }, heading), el('th', { scope: 'col', class: 'figure' }, 'Visitors'), el('th', { scope: 'col', class: 'figure' }, 'Page views')),
  );
  const body = el(
    'tbody',
    {},
    ...rows.map((row) => {
      const bar = el('span', { class: 'bar', 'aria-hidden': 'true' });
      // Set on the element, and not as a style attribute, which the page's policy refuses.
      bar.style.width = `${row.visitors > 0 ? Math.max(1, (row.visitors / most) * 100) : 0}%`;
      return el(
        'tr',
        {},
        el('th', { scope: 'row' }, ...name(row), bar),
        el('td', { class: 'figure' }, number(row.visitors)),
        el('td', { class: 'figure' }, number(row.views)),
      );
    }),
  );
  if (rows.length === 0) body.append(el('tr', {}, el('td', { colspan: '3', class: 'none' }, empty)));
  const cut = el('tfoot', {}, el('tr', {}, el('td', { colspan: '3', class: 'none' }, 'Only those with the most visitors are listed.')));
  table.replaceChildren(head, body, ...(more ? [cut] : []));
}

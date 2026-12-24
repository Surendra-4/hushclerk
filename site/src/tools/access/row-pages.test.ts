import { describe, expect, it } from 'vitest';
import { PAGE_ROWS, RowPages } from './row-pages';

interface Fetch {
  offset: number;
  limit: number;
  resolve: (rows: number[]) => void;
  reject: (error: unknown) => void;
}

/** Lets the promise chain that follows a fetch run to its end. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

/** A table of numbered rows that answers a fetch only when the test says so. */
function slowTable(rowCount = 1_000_000, keep = 50) {
  const fetches: Fetch[] = [];
  let changes = 0;
  const pages = new RowPages<number>({
    rowCount,
    keep,
    fetch: (offset, limit) => new Promise((resolve, reject) => fetches.push({ offset, limit, resolve, reject })),
    changed: () => changes++,
  });
  /** Answers the oldest fetch still waiting with its rows, and lets the pages take them in. */
  const answer = async (): Promise<void> => {
    const fetch = fetches.shift();
    if (fetch === undefined) throw new Error('No fetch is waiting');
    fetch.resolve(Array.from({ length: fetch.limit }, (_, index) => fetch.offset + index));
    await settle();
  };
  /** Answers until nothing more is asked for. */
  const answerAll = async (): Promise<void> => {
    while (fetches.length > 0) await answer();
  };
  return { pages, fetches, answer, answerAll, changes: () => changes };
}

/** The page each waiting fetch is for. */
const waiting = (fetches: readonly Fetch[]): number[] => fetches.map(({ offset }) => offset / PAGE_ROWS);

describe('RowPages', () => {
  it('has no rows until the grid says which are in view, then fetches the page they are on', async () => {
    const { pages, fetches, answer, changes } = slowTable();
    expect(pages.row(0)).toBeUndefined();
    expect(fetches).toEqual([]);

    pages.show(0, 40);

    expect(fetches[0]).toMatchObject({ offset: 0, limit: PAGE_ROWS });
    expect(pages.row(5)).toBeUndefined();
    await answer();
    expect(pages.row(5)).toBe(5);
    expect(pages.row(PAGE_ROWS - 1)).toBe(PAGE_ROWS - 1);
    expect(changes()).toBe(1);
  });

  it('fetches the page on each side of the view as well, so that a scroll finds its rows waiting', async () => {
    const { pages, fetches, answerAll, changes } = slowTable();

    pages.show(10 * PAGE_ROWS, 10 * PAGE_ROWS + 40);
    // The page in view first, then the one after it; the one before follows when there is room.
    expect(waiting(fetches)).toEqual([10, 11]);
    await answerAll();

    expect(pages.row(11 * PAGE_ROWS)).toBe(11 * PAGE_ROWS);
    expect(pages.row(10 * PAGE_ROWS - 1)).toBe(10 * PAGE_ROWS - 1);
    expect(pages.row(12 * PAGE_ROWS)).toBeUndefined();
    // Only the page in view changed what is drawn.
    expect(changes()).toBe(1);
  });

  it('fetches both pages when the rows in view lie across two', async () => {
    const { pages, fetches, answerAll, changes } = slowTable();

    pages.show(PAGE_ROWS - 10, PAGE_ROWS + 30);

    expect(waiting(fetches)).toEqual([0, 1]);
    await answerAll();
    expect(pages.row(PAGE_ROWS - 1)).toBe(PAGE_ROWS - 1);
    expect(pages.row(PAGE_ROWS)).toBe(PAGE_ROWS);
    expect(changes()).toBe(2);
  });

  it('asks for nothing before the first row or after the last', async () => {
    const { pages, fetches, answerAll } = slowTable(PAGE_ROWS + 50);

    pages.show(PAGE_ROWS, PAGE_ROWS + 40);
    await answerAll();
    pages.show(0, 40);
    await answerAll();

    // Two pages in all: the one in view at the end of the table, and the one before it.
    expect(pages.row(PAGE_ROWS + 49)).toBe(PAGE_ROWS + 49);
    expect(pages.row(0)).toBe(0);
    expect(fetches).toEqual([]);
  });

  it('does not fetch a page twice, whether it is on its way or already here', async () => {
    const { pages, fetches, answerAll } = slowTable();

    pages.show(0, 40);
    pages.show(10, 50);
    expect(waiting(fetches)).toEqual([0, 1]);
    await answerAll();
    pages.show(20, 60);

    expect(fetches).toEqual([]);
  });

  it('fetches where a fast scroll ends, not every page it passed', async () => {
    const { pages, fetches, answer, answerAll } = slowTable();

    // Each call is one frame of a scroll that runs from the top of a long table to row 400,000.
    for (let top = 0; top <= 400_000; top += 20_000) pages.show(top, top + 40);
    // Two fetches were under way before the scroll moved on; the rest of what it passed was never asked for.
    expect(waiting(fetches)).toEqual([0, 1]);
    await answer();

    expect(waiting(fetches)).toEqual([1, 2000]);
    await answerAll();
    expect(pages.row(400_010)).toBe(400_010);
    expect(pages.row(20_000)).toBeUndefined();
  });

  it('lets go of the pages furthest from view, so a long table never sits in memory whole', async () => {
    const { pages, answerAll } = slowTable(1_000_000, 50);

    for (let page = 0; page < 60; page++) {
      pages.show(page * PAGE_ROWS, page * PAGE_ROWS + 40);
      await answerAll();
    }

    expect(pages.row(59 * PAGE_ROWS)).toBe(59 * PAGE_ROWS);
    expect(pages.row(30 * PAGE_ROWS)).toBe(30 * PAGE_ROWS);
    expect(pages.row(0)).toBeUndefined();
  });

  it('keeps fewer pages of a table that asks for it, though never too few to scroll in', async () => {
    const { pages, answerAll } = slowTable(1_000_000, 1);

    for (let page = 0; page < 20; page++) {
      pages.show(page * PAGE_ROWS, page * PAGE_ROWS + 40);
      await answerAll();
    }

    // The view, the page on each side, and a few behind.
    expect(pages.row(20 * PAGE_ROWS)).toBe(20 * PAGE_ROWS);
    expect(pages.row(18 * PAGE_ROWS)).toBe(18 * PAGE_ROWS);
    expect(pages.row(10 * PAGE_ROWS)).toBeUndefined();
  });

  it('fetches a page again when the view comes back to one it let go of', async () => {
    const { pages, fetches, answerAll } = slowTable();
    for (let page = 0; page < 60; page++) {
      pages.show(page * PAGE_ROWS, page * PAGE_ROWS + 40);
      await answerAll();
    }

    pages.show(0, 40);

    expect(waiting(fetches)).toEqual([0, 1]);
    await answerAll();
    expect(pages.row(0)).toBe(0);
  });

  it('remembers a stretch that could not be fetched and goes on with the rest', async () => {
    const { pages, fetches, answerAll, changes } = slowTable();
    const lost = new Error('The worker has stopped');

    pages.show(PAGE_ROWS - 10, PAGE_ROWS + 30);
    fetches.shift()?.reject(lost);
    await settle();
    await answerAll();

    expect(pages.anyFailed).toBe(true);
    expect(pages.hasFailed(0)).toBe(true);
    expect(pages.hasFailed(PAGE_ROWS)).toBe(false);
    expect(pages.row(0)).toBeUndefined();
    expect(pages.row(PAGE_ROWS)).toBe(PAGE_ROWS);
    expect(changes()).toBe(2);
    // What failed is not asked for again.
    pages.show(0, 40);
    expect(fetches).toEqual([]);
  });
});

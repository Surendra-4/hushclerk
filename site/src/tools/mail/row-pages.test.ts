import { describe, expect, it } from 'vitest';
import { PAGE_ROWS, RowPages } from './row-pages';

/** A source of numbered rows whose fetches are answered by hand, to see which are under way. */
function source() {
  const asked: number[] = [];
  const answers: { rows: () => void; fail: () => void }[] = [];
  let changes = 0;
  const pages = new RowPages<number>(
    (offset, limit) =>
      new Promise((resolve, reject) => {
        asked.push(offset);
        answers.push({
          rows: () => resolve(Array.from({ length: limit }, (_, index) => offset + index)),
          fail: () => reject(new Error('unreadable')),
        });
      }),
    () => {
      changes++;
    },
  );
  /** Answers the fetch under way and lets what follows from it happen. */
  const answer = async (how: 'rows' | 'fail' = 'rows'): Promise<void> => {
    answers[answers.length - 1][how]();
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { pages, asked, answer, changes: () => changes };
}

describe('RowPages', () => {
  it('fetches the pages in view one at a time, in order, and says when rows have arrived', async () => {
    const { pages, asked, answer, changes } = source();
    pages.show(90, 230);
    expect(asked).toEqual([0]);
    expect(pages.row(95)).toBeUndefined();

    await answer();
    expect(pages.row(95)).toBe(95);
    expect(changes()).toBe(1);
    expect(asked).toEqual([0, PAGE_ROWS]);

    await answer();
    await answer();
    expect(asked).toEqual([0, PAGE_ROWS, 2 * PAGE_ROWS]);
    expect(pages.row(229)).toBe(229);
    expect(changes()).toBe(3);
  });

  it('after a quick scroll fetches where the scroll ended, not what it passed', async () => {
    const { pages, asked, answer } = source();
    pages.show(0, 40);
    pages.show(5_000, 5_040);
    pages.show(49_900, 49_940);
    expect(asked).toEqual([0]);

    await answer();
    expect(asked).toEqual([0, 49_900]);
    await answer();
    expect(pages.row(49_939)).toBe(49_939);
    expect(pages.row(5_000)).toBeUndefined();
  });

  it('does not fetch a page twice', async () => {
    const { pages, asked, answer } = source();
    pages.show(0, 40);
    await answer();
    pages.show(10, 50);
    pages.show(0, 40);
    expect(asked).toEqual([0]);
  });

  it('marks the rows of a page that could not be fetched, and goes on to the next', async () => {
    const { pages, asked, answer, changes } = source();
    pages.show(0, 150);
    await answer('fail');
    expect(pages.hasFailed(42)).toBe(true);
    expect(pages.row(42)).toBeUndefined();
    expect(changes()).toBe(1);
    expect(asked).toEqual([0, PAGE_ROWS]);

    await answer();
    expect(pages.hasFailed(142)).toBe(false);
    expect(pages.row(142)).toBe(142);
  });

  it('lets go of the pages furthest from the view, so a long scroll does not hold the whole list', async () => {
    const { pages, answer } = source();
    for (let page = 0; page < 60; page++) {
      pages.show(page * PAGE_ROWS, page * PAGE_ROWS + 30);
      await answer();
    }
    expect(pages.row(59 * PAGE_ROWS)).toBe(59 * PAGE_ROWS);
    expect(pages.row(25 * PAGE_ROWS)).toBe(25 * PAGE_ROWS);
    expect(pages.row(0)).toBeUndefined();
    expect(pages.row(15 * PAGE_ROWS)).toBeUndefined();
  });
});

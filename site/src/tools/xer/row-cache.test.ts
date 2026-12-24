import { describe, expect, it } from 'vitest';
import { BLOCK_SIZE, blockRange, createRowCache } from './row-cache';
import type { RowRange } from './row-cache';

/** A view of numbered rows that answers when told to, and remembers what it was asked for. */
function fakeView(rowCount: number) {
  const asked: RowRange[] = [];
  const waiting: (() => void)[] = [];
  let arrivals = 0;
  let stale = false;
  const cache = createRowCache<string>(
    (from, to) =>
      new Promise((resolve) => {
        asked.push({ from, to });
        const rows = Array.from({ length: Math.min(to, rowCount) - from }, (_, i) => `row ${from + i}`);
        waiting.push(() => resolve(stale ? null : rows));
      }),
    () => {
      arrivals++;
    },
  );
  cache.reset(rowCount, 0, []);
  return {
    cache,
    asked,
    arrivals: () => arrivals,
    /** Lets every fetch asked for so far return, and waits for the cache to take the rows in. */
    async answer(options: { stale?: boolean } = {}) {
      stale = options.stale === true;
      for (const resolve of waiting.splice(0)) resolve();
      await new Promise((resolve) => setTimeout(resolve));
    },
  };
}

describe('blockRange', () => {
  it('widens a run of rows to whole blocks', () => {
    expect(blockRange(0, 20)).toEqual({ from: 0, to: BLOCK_SIZE });
    expect(blockRange(70, 130)).toEqual({ from: BLOCK_SIZE, to: 3 * BLOCK_SIZE });
    expect(blockRange(BLOCK_SIZE, 2 * BLOCK_SIZE)).toEqual({ from: BLOCK_SIZE, to: 2 * BLOCK_SIZE });
  });
});

describe('the row cache', () => {
  it('fetches the blocks in view and hands out their rows once they arrive', async () => {
    const view = fakeView(1000);
    view.cache.show(70, 100);
    expect(view.asked).toEqual([{ from: 64, to: 128 }]);
    expect(view.cache.rowAt(70)).toBeUndefined();

    await view.answer();
    expect(view.cache.rowAt(70)).toBe('row 70');
    expect(view.cache.rowAt(127)).toBe('row 127');
    expect(view.cache.rowAt(128)).toBeUndefined();
    expect(view.arrivals()).toBe(1);
  });

  it('asks once for a run of missing blocks', () => {
    const view = fakeView(1000);
    view.cache.show(60, 200);
    expect(view.asked).toEqual([{ from: 0, to: 256 }]);
  });

  it('does not ask again for rows it holds or is waiting for', async () => {
    const view = fakeView(1000);
    view.cache.show(0, 30);
    view.cache.show(10, 40);
    expect(view.asked).toHaveLength(1);

    await view.answer();
    view.cache.show(20, 50);
    expect(view.asked).toHaveLength(1);
  });

  it('fetches only what is missing around rows it already holds', async () => {
    const view = fakeView(1000);
    view.cache.show(64, 128);
    await view.answer();
    view.cache.show(0, 192);
    expect(view.asked.slice(1)).toEqual([
      { from: 0, to: 64 },
      { from: 128, to: 192 },
    ]);
  });

  it('stops at the last row of the view', async () => {
    const view = fakeView(100);
    view.cache.show(90, 140);
    expect(view.asked).toEqual([{ from: 64, to: 100 }]);

    await view.answer();
    expect(view.cache.rowAt(99)).toBe('row 99');
    expect(view.cache.rowAt(100)).toBeUndefined();
    view.cache.show(90, 140);
    expect(view.asked).toHaveLength(1);
  });

  it('asks for nothing in an empty view', () => {
    const view = fakeView(0);
    view.cache.show(0, 30);
    expect(view.asked).toEqual([]);
  });

  it('keeps the rows that came with a new view and forgets the old ones', async () => {
    const view = fakeView(1000);
    view.cache.show(0, 30);
    await view.answer();

    view.cache.reset(70, 64, ['a', 'b', 'c', 'd', 'e', 'f']);
    expect(view.cache.rowAt(0)).toBeUndefined();
    expect(view.cache.rowAt(64)).toBe('a');
    expect(view.cache.rowAt(69)).toBe('f');
  });

  it('drops rows that arrive after the view has changed', async () => {
    const view = fakeView(1000);
    view.cache.show(0, 30);
    view.cache.reset(500, 0, []);
    await view.answer();
    expect(view.cache.rowAt(0)).toBeUndefined();
    expect(view.arrivals()).toBe(0);

    view.cache.show(0, 30);
    expect(view.asked).toHaveLength(2);
  });

  it('asks again later for rows the worker would not give', async () => {
    const view = fakeView(1000);
    view.cache.show(0, 30);
    await view.answer({ stale: true });
    expect(view.cache.rowAt(0)).toBeUndefined();

    view.cache.show(0, 30);
    expect(view.asked).toHaveLength(2);
  });

  it('lets go of blocks far from view, and fetches them again when they are needed', async () => {
    const view = fakeView(100_000);
    for (let first = 0; first < 50 * BLOCK_SIZE; first += BLOCK_SIZE) {
      view.cache.show(first, first + 30);
      await view.answer();
    }
    expect(view.cache.rowAt(49 * BLOCK_SIZE)).toBe(`row ${49 * BLOCK_SIZE}`);
    expect(view.cache.rowAt(0)).toBeUndefined();

    const before = view.asked.length;
    view.cache.show(0, 30);
    expect(view.asked).toHaveLength(before + 1);
  });
});

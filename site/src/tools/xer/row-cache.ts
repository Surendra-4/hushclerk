/**
 * The rows the page holds. The schedule stays in the worker; the page fetches the rows in view,
 * a block at a time, and forgets the blocks it has scrolled far away from. That keeps what
 * crosses to the page, and what it keeps, the same size for 500 activities as for 50,000.
 */

/** Rows are fetched in blocks of this many. */
export const BLOCK_SIZE = 64;

/** Blocks kept before the ones furthest from view are dropped: a few screens each way. */
const KEPT_BLOCKS = 32;

/** A run of rows: `from` up to, not including, `to`. */
export interface RowRange {
  from: number;
  to: number;
}

/**
 * Fetches rows `from` up to `to` of the view as it is now. Resolves to null when there is nothing
 * to keep: the view changed in the meantime, or the fetch failed and has been reported.
 */
export type RowSource<Row> = (from: number, to: number) => Promise<readonly Row[] | null>;

export interface RowCache<Row> {
  /** The row at `index`, once it has arrived. */
  rowAt(index: number): Row | undefined;
  /** Says which rows are in view now, and fetches the blocks of them that are missing. */
  show(first: number, end: number): void;
  /**
   * Starts again for a view of `rowCount` rows, keeping `rows`, the rows from `from` on that came
   * with the news of the change. `from` must begin a block, as `blockRange` gives it.
   */
  reset(rowCount: number, from: number, rows: readonly Row[]): void;
}

/** The whole blocks that cover rows `first` up to `end`. */
export function blockRange(first: number, end: number): RowRange {
  return {
    from: Math.floor(first / BLOCK_SIZE) * BLOCK_SIZE,
    to: Math.ceil(end / BLOCK_SIZE) * BLOCK_SIZE,
  };
}

/**
 * @param fetchRows asks the worker for rows
 * @param onArrive called when fetched rows have been stored, so that the view can draw them
 */
export function createRowCache<Row>(fetchRows: RowSource<Row>, onArrive: () => void): RowCache<Row> {
  const blocks = new Map<number, readonly Row[]>();
  const pending = new Set<number>();
  let rowCount = 0;
  // Counts the views: a fetch that began under an earlier one is dropped when it returns.
  let view = 0;

  const store = (from: number, rows: readonly Row[]): void => {
    for (let start = 0; start < rows.length; start += BLOCK_SIZE) {
      const block = rows.slice(start, start + BLOCK_SIZE);
      // A short block is whole only at the end of the view.
      if (block.length === BLOCK_SIZE || from + start + block.length === rowCount) {
        blocks.set((from + start) / BLOCK_SIZE, block);
      }
    }
  };

  const dropFarFrom = (first: number, end: number): void => {
    if (blocks.size <= KEPT_BLOCKS) return;
    const middle = (first + end) / 2 / BLOCK_SIZE;
    const byDistance = [...blocks.keys()].sort((a, b) => Math.abs(b + 0.5 - middle) - Math.abs(a + 0.5 - middle));
    for (const block of byDistance.slice(0, blocks.size - KEPT_BLOCKS)) blocks.delete(block);
  };

  const fetchBlocks = async (from: number, to: number, first: number, end: number): Promise<void> => {
    const fetchedFor = view;
    for (let block = from / BLOCK_SIZE; block < to / BLOCK_SIZE; block++) pending.add(block);
    const rows = await fetchRows(from, to);
    if (fetchedFor !== view) return;
    for (let block = from / BLOCK_SIZE; block < to / BLOCK_SIZE; block++) pending.delete(block);
    if (rows === null) return;
    store(from, rows);
    dropFarFrom(first, end);
    onArrive();
  };

  return {
    rowAt(index) {
      return blocks.get(Math.floor(index / BLOCK_SIZE))?.[index % BLOCK_SIZE];
    },

    show(first, end) {
      const wanted = blockRange(Math.max(0, first), Math.min(end, rowCount));
      // One request for each run of missing blocks; in a steady scroll that is one block.
      let runStart = -1;
      for (let from = wanted.from; from <= wanted.to; from += BLOCK_SIZE) {
        const block = from / BLOCK_SIZE;
        const missing = from < wanted.to && !blocks.has(block) && !pending.has(block);
        if (missing && runStart < 0) runStart = from;
        if (!missing && runStart >= 0) {
          void fetchBlocks(runStart, Math.min(from, rowCount), first, end);
          runStart = -1;
        }
      }
    },

    reset(count, from, rows) {
      view++;
      rowCount = count;
      blocks.clear();
      pending.clear();
      store(from, rows);
    },
  };
}

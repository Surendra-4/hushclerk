/** Rows fetched together. A screenful and the rows drawn beyond its edges fit in one or two pages. */
export const PAGE_ROWS = 100;

/** Pages kept. Beyond this, the page furthest from the rows in view is let go. */
const MAX_PAGES = 40;

/**
 * The rows of one list as a grid needs them: fetched a page at a time as they come into view and
 * kept while they are near it, so the list holds a few thousand rows however long the folder is.
 *
 * One page is fetched at a time, and the next one is chosen only when it has arrived. A mail
 * reader reads a folder in order and serves neighbouring rows from what it has just read, so
 * pages asked for side by side would each cost a read of their own; and a quick scroll through
 * fifty thousand rows fetches where the scroll ends, not everything it passed.
 */
export class RowPages<Row> {
  private readonly pages = new Map<number, readonly Row[]>();
  private readonly failed = new Set<number>();
  private loading = false;
  /** The pages that hold the rows in view: the first, and one past the last. */
  private wanted: readonly [first: number, end: number] = [0, 0];

  /**
   * `fetch` resolves to rows `offset` to `offset + limit`. `changed` is called whenever rows
   * that `row` answers for have arrived or have failed to.
   */
  constructor(
    private readonly fetch: (offset: number, limit: number) => Promise<readonly Row[]>,
    private readonly changed: () => void,
  ) {}

  /** The row at `index`, or undefined while it has not been fetched, and for good when its fetch failed. */
  row(index: number): Row | undefined {
    return this.pages.get(Math.floor(index / PAGE_ROWS))?.[index % PAGE_ROWS];
  }

  /** Whether the row at `index` is one that could not be fetched. */
  hasFailed(index: number): boolean {
    return this.failed.has(Math.floor(index / PAGE_ROWS));
  }

  /** Tells which rows are in view, `start` up to but not including `end`, so that they are fetched. */
  show(start: number, end: number): void {
    this.wanted = [Math.floor(start / PAGE_ROWS), Math.ceil(end / PAGE_ROWS)];
    this.fetchNext();
  }

  private fetchNext(): void {
    if (this.loading) return;
    const [first, end] = this.wanted;
    for (let page = first; page < end; page++) {
      if (this.pages.has(page) || this.failed.has(page)) continue;
      this.loading = true;
      void this.fetch(page * PAGE_ROWS, PAGE_ROWS)
        .then(
          (rows) => this.keep(page, rows),
          () => this.failed.add(page),
        )
        .then(() => {
          this.loading = false;
          this.changed();
          this.fetchNext();
        });
      return;
    }
  }

  private keep(page: number, rows: readonly Row[]): void {
    this.pages.set(page, rows);
    if (this.pages.size <= MAX_PAGES) return;
    const [first, end] = this.wanted;
    const middle = (first + end) / 2;
    let furthest = page;
    for (const kept of this.pages.keys()) {
      if (Math.abs(kept - middle) > Math.abs(furthest - middle)) furthest = kept;
    }
    this.pages.delete(furthest);
  }
}

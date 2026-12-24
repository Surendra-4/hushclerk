/** Rows fetched together. A screenful and the rows drawn beyond its edges fit in one or two. */
export const PAGE_ROWS = 200;
/** Fetches under way at once: two, so that a jump to another part of the table is not kept waiting behind the last one. */
const MAX_LOADING = 2;
/** The fewest pages kept: those in view, the one on each side of them, and a little of where the view has been. */
const MIN_PAGES = 6;

export interface RowSource<Row> {
  /** How many rows the table has. */
  rowCount: number;
  /** Resolves to rows `offset` to `offset + limit`. */
  fetch(offset: number, limit: number): Promise<readonly Row[]>;
  /** The most pages to keep. A table of many columns is given fewer, so that what is kept stays small. */
  keep: number;
  /** Called whenever a row in view has arrived, or could not be fetched. */
  changed(): void;
}

/**
 * The rows of one table as a grid needs them: fetched a page at a time as they come into view,
 * and kept while they are near it. The page on each side of the view is fetched as well, so that
 * an ordinary scroll finds its rows waiting. It only ever asks for rows around where the view is
 * now, so a quick scroll through a million rows fetches where it ends and not everything it passed.
 */
export class RowPages<Row> {
  private readonly pages = new Map<number, readonly Row[]>();
  private readonly loading = new Set<number>();
  /** Pages whose fetch was rejected. They are not asked for again. */
  private readonly failures = new Set<number>();
  private readonly pageCount: number;
  private readonly keep: number;
  /** The pages that hold the rows in view: the first, and one past the last. */
  private view: readonly [first: number, end: number] = [0, 0];

  constructor(private readonly source: RowSource<Row>) {
    this.pageCount = Math.ceil(source.rowCount / PAGE_ROWS);
    this.keep = Math.max(MIN_PAGES, source.keep);
  }

  /** The row at `index`, or undefined while it has not been fetched, and for good when its fetch failed. */
  row(index: number): Row | undefined {
    return this.pages.get(Math.floor(index / PAGE_ROWS))?.[index % PAGE_ROWS];
  }

  /** Whether the row at `index` is one that could not be fetched. */
  hasFailed(index: number): boolean {
    return this.failures.has(Math.floor(index / PAGE_ROWS));
  }

  /** Tells which rows are in view, `start` up to but not including `end`, so that they are fetched. */
  show(start: number, end: number): void {
    this.view = [Math.floor(start / PAGE_ROWS), Math.ceil(end / PAGE_ROWS)];
    this.fetchAround();
  }

  /** Whether any rows that were asked for could not be fetched. */
  get anyFailed(): boolean {
    return this.failures.size > 0;
  }

  private inView(page: number): boolean {
    return page >= this.view[0] && page < this.view[1];
  }

  /** The pages to have: those in view first, then the one after them and the one before. */
  private *around(): Generator<number> {
    const [first, end] = this.view;
    for (let page = first; page < end; page++) yield page;
    yield end;
    yield first - 1;
  }

  private fetchAround(): void {
    for (const page of this.around()) {
      if (this.loading.size >= MAX_LOADING) return;
      if (page < 0 || page >= this.pageCount) continue;
      if (this.pages.has(page) || this.loading.has(page) || this.failures.has(page)) continue;
      this.loading.add(page);
      void this.source
        .fetch(page * PAGE_ROWS, PAGE_ROWS)
        .then(
          (rows) => this.store(page, rows),
          () => {
            this.failures.add(page);
          },
        )
        .then(() => {
          this.loading.delete(page);
          // A page that arrives beside the view changes nothing that is drawn.
          if (this.inView(page)) this.source.changed();
          this.fetchAround();
        });
    }
  }

  private store(page: number, rows: readonly Row[]): void {
    this.pages.set(page, rows);
    if (this.pages.size <= this.keep) return;
    const middle = (this.view[0] + this.view[1]) / 2;
    let furthest = page;
    for (const kept of this.pages.keys()) {
      if (Math.abs(kept - middle) > Math.abs(furthest - middle)) furthest = kept;
    }
    this.pages.delete(furthest);
  }
}

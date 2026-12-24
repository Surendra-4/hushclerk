import { damaged } from './access-error';
import { PAGE_TYPE_DATA, ROW_MOVED, ROW_OFFSET_MASK, ROW_SKIP, type DatabaseFile } from './database-file';
import { StorageType, type ColumnDefinition, type TableDefinition } from './table-definition';
import { pagesInUsageMap } from './usage-map';

/** Turns one field, `length` bytes at file offset `start`, into a value. */
export type FieldReader<T> = (start: number, length: number) => T;

export interface Field<T> {
  column: ColumnDefinition;
  read: FieldReader<T>;
}

/** Bytes that fixed-length types take in a row. Fixed-length text and binary take their declared length. */
const FIXED_SIZES: Readonly<Record<number, number>> = {
  [StorageType.Byte]: 1,
  [StorageType.Integer]: 2,
  [StorageType.LongInteger]: 4,
  [StorageType.Currency]: 8,
  [StorageType.Single]: 4,
  [StorageType.Double]: 8,
  [StorageType.DateTime]: 8,
  [StorageType.Guid]: 16,
  [StorageType.Decimal]: 17,
  [StorageType.Complex]: 4,
  [StorageType.BigInteger]: 8,
  [StorageType.DateTimeExtended]: 42,
};

const IN_NULL_MASK = 0;
const FIXED = 1;
const VARIABLE = 2;

/** A moved row is found by following pointers; real files chain one or two. */
const MAX_MOVES = 64;
/** Access 97 rows hold variable-column offsets in one byte each, with a "jump" recorded at every 256 bytes. */
const JUMP = 256;

/**
 * Reads the rows of one table. Building it walks the table's data pages once to count their rows,
 * after which any stretch of rows is found by a binary search over those counts.
 *
 * Damage does not stop a read: a field that cannot be decoded, or every field of a row that
 * cannot be found, comes back as the `unreadable` value given to the constructor.
 */
export class TableReader<T> {
  /** Rows that can be read: live rows on the data pages the file still has. */
  readonly rowCount: number;
  /**
   * Pages the table lists that the file ends before, or that no longer hold this table's rows.
   * Their rows are lost. No healthy file has any.
   */
  readonly lostPages: number;
  /** Fields that came back as `unreadable`, over every read so far. */
  unreadableFields = 0;

  private readonly pages: Uint32Array;
  /** `rowsBefore[i]` is the count of rows on the pages before `pages[i]`; one entry more than pages. */
  private readonly rowsBefore: Uint32Array;
  private readonly kinds: Uint8Array;
  private readonly bits: Uint16Array;
  /** Offset in the fixed part of a row, or index in its table of variable offsets. */
  private readonly places: Uint16Array;
  private readonly sizes: Uint16Array;
  private readonly readers: FieldReader<T>[];
  private readonly offsets = new Uint16Array(JUMP + 1);

  constructor(
    private readonly file: DatabaseFile,
    private readonly definition: TableDefinition,
    fields: readonly Field<T>[],
    private readonly unreadable: T,
  ) {
    this.kinds = new Uint8Array(fields.length);
    this.bits = new Uint16Array(fields.length);
    this.places = new Uint16Array(fields.length);
    this.sizes = new Uint16Array(fields.length);
    this.readers = fields.map((field) => field.read);
    fields.forEach(({ column }, index) => {
      this.bits[index] = column.number;
      if (column.type === StorageType.YesNo && !column.calculated) {
        this.kinds[index] = IN_NULL_MASK;
      } else if (column.fixedLength) {
        this.kinds[index] = FIXED;
        this.places[index] = column.fixedOffset;
        // A calculated column declares the length of its wrapped value, which is longer than its type.
        this.sizes[index] = Math.max(FIXED_SIZES[column.type] ?? 0, column.length);
      } else {
        this.kinds[index] = VARIABLE;
        this.places[index] = column.variableIndex;
      }
    });

    const { bytes, view, format } = file;
    const pages: number[] = [];
    const rowsBefore = [0];
    let rowCount = 0;
    let lostPages = 0;
    for (const page of pagesInUsageMap(file, definition.ownedPagesPointer)) {
      const start = page * format.pageSize;
      if (!file.hasPage(page) || bytes[start] !== PAGE_TYPE_DATA || view.getUint32(start + 4, true) !== definition.page) {
        lostPages++;
        continue;
      }
      const slots = this.slotCount(start);
      let live = 0;
      for (let slot = 0; slot < slots; slot++) {
        if ((view.getUint16(start + format.dataPage.rowOffsets + slot * 2, true) & ROW_SKIP) === 0) live++;
      }
      if (live === 0) continue;
      rowCount += live;
      pages.push(page);
      rowsBefore.push(rowCount);
    }
    this.pages = Uint32Array.from(pages);
    this.rowsBefore = Uint32Array.from(rowsBefore);
    this.rowCount = rowCount;
    this.lostPages = lostPages;
  }

  /** Rows `offset` to `offset + limit`, in storage order, one value per field. */
  read(offset: number, limit: number): (T | boolean | null)[][] {
    const rows: (T | boolean | null)[][] = [];
    if (!(offset >= 0) || !(limit > 0) || offset >= this.rowCount) return rows;
    const { view, format } = this.file;

    let low = 0;
    let high = this.pages.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.rowsBefore[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    let skip = Math.floor(offset) - this.rowsBefore[low];

    for (let index = low; index < this.pages.length && rows.length < limit; index++) {
      const start = this.pages[index] * format.pageSize;
      const slots = this.slotCount(start);
      for (let slot = 0; slot < slots && rows.length < limit; slot++) {
        const entry = view.getUint16(start + format.dataPage.rowOffsets + slot * 2, true);
        if (entry & ROW_SKIP) continue;
        if (skip > 0) skip--;
        else rows.push(this.row(start, slot, entry));
      }
    }
    return rows;
  }

  private slotCount(pageStart: number): number {
    const { view, format } = this.file;
    const slots = view.getUint16(pageStart + format.dataPage.rowCount, true);
    if (format.dataPage.rowOffsets + slots * 2 > format.pageSize) throw damaged('a data page lists more rows than fit on it');
    return slots;
  }

  /** Decodes the row in a slot. A row that cannot be found reads as unreadable in every field. */
  private row(pageStart: number, slot: number, entry: number): (T | boolean | null)[] {
    try {
      return this.locatedRow(pageStart, slot, entry);
    } catch {
      this.unreadableFields += this.readers.length;
      return new Array<T>(this.readers.length).fill(this.unreadable);
    }
  }

  /** Goes to a row's new place when it was moved, then decodes it. */
  private locatedRow(pageStart: number, slot: number, entry: number): (T | boolean | null)[] {
    const { view, format } = this.file;
    for (let moves = 0; ; moves++) {
      const slotAt = pageStart + format.dataPage.rowOffsets + slot * 2;
      const start = pageStart + (entry & ROW_OFFSET_MASK);
      const end = pageStart + (slot === 0 ? format.pageSize : view.getUint16(slotAt - 2, true) & ROW_OFFSET_MASK);
      if (start > end || end > pageStart + format.pageSize) throw damaged('a row has impossible bounds');
      if ((entry & ROW_MOVED) === 0) return this.fields(start, end);

      if (end - start < 4 || moves === MAX_MOVES) throw damaged('a moved row cannot be followed');
      const pointer = view.getUint32(start, true);
      pageStart = this.file.typedPageStart(Math.floor(pointer / 256), PAGE_TYPE_DATA);
      slot = pointer % 256;
      if (slot >= this.slotCount(pageStart)) throw damaged('a moved row points to a row that does not exist');
      entry = view.getUint16(pageStart + format.dataPage.rowOffsets + slot * 2, true);
    }
  }

  /**
   * A row is: the count of columns it was written with, the fixed-length values, the
   * variable-length values, a table of their offsets stored backwards, the count of that
   * table's entries, and a bit per column that is set when the column has a value.
   */
  private fields(rowStart: number, rowEnd: number): (T | boolean | null)[] {
    const { bytes, view, format } = this.file;
    const wide = format.countSize === 2;
    if (rowEnd - rowStart < format.countSize) throw damaged('a row is too short to hold anything');
    const columnCount = wide ? view.getUint16(rowStart, true) : bytes[rowStart];
    const maskAt = rowEnd - ((columnCount + 7) >> 3);
    const dataStart = rowStart + format.countSize;
    if (maskAt < dataStart) throw damaged('a row is shorter than its own column list');

    let variableCount = 0;
    let tableAt = 0;
    if (this.definition.variableColumnCount > 0) {
      if (wide) {
        tableAt = maskAt - 4;
        variableCount = tableAt >= dataStart ? view.getUint16(maskAt - 2, true) : 0;
        if (tableAt - variableCount * 2 < dataStart) throw damaged('a row has more variable fields than fit in it');
      } else {
        variableCount = this.jumpOffsets(rowStart, rowEnd, maskAt);
      }
    }

    const cells = new Array<T | boolean | null>(this.readers.length);
    for (let index = 0; index < cells.length; index++) {
      const bit = this.bits[index];
      const hasValue = bit < columnCount && (bytes[maskAt + (bit >> 3)] & (1 << (bit & 7))) !== 0;
      const kind = this.kinds[index];
      if (kind === IN_NULL_MASK) {
        cells[index] = hasValue;
      } else if (!hasValue) {
        cells[index] = null;
      } else if (kind === FIXED) {
        const at = dataStart + this.places[index];
        // A row written before the column was added has no room for it.
        cells[index] = at + this.sizes[index] <= maskAt ? this.field(index, at, this.sizes[index]) : null;
      } else {
        const place = this.places[index];
        if (place >= variableCount) {
          cells[index] = null;
          continue;
        }
        const from = wide ? view.getUint16(tableAt - place * 2, true) : this.offsets[place];
        const to = wide ? view.getUint16(tableAt - place * 2 - 2, true) : this.offsets[place + 1];
        cells[index] = from > to || rowStart + to > maskAt ? this.lost() : this.field(index, rowStart + from, to - from);
      }
    }
    return cells;
  }

  /** One field through its reader. What a reader cannot decode, such as a long text whose pages are gone, is unreadable. */
  private field(index: number, start: number, length: number): T {
    try {
      return this.readers[index](start, length);
    } catch {
      return this.lost();
    }
  }

  private lost(): T {
    this.unreadableFields++;
    return this.unreadable;
  }

  /**
   * Access 97: fills `offsets` with the row's variable-field offsets and returns how many fields
   * there are. Each offset is one byte; the jump table before them names, for every 256 bytes of
   * row, the first field that starts beyond it.
   */
  private jumpOffsets(rowStart: number, rowEnd: number, maskAt: number): number {
    const { bytes } = this.file;
    const dataStart = rowStart + 1;
    if (maskAt - 1 < dataStart) return 0;
    const variableCount = bytes[maskAt - 1];
    let jumps = Math.floor((rowEnd - rowStart - 1) / JUMP);
    const tableAt = maskAt - 2 - jumps;
    if (tableAt - variableCount < dataStart) throw damaged('a row has more variable fields than fit in it');
    // The last jump is a filler when the fields end before the boundary it stands for.
    if (Math.floor((tableAt - rowStart - variableCount) / JUMP) < jumps) jumps--;

    let passed = 0;
    for (let field = 0; field <= variableCount; field++) {
      while (passed < jumps && bytes[maskAt - 2 - passed] === field) passed++;
      this.offsets[field] = bytes[tableAt - field] + passed * JUMP;
    }
    return variableCount;
  }
}

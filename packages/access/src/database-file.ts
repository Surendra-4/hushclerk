import { damaged } from './access-error';
import type { JetFormat } from './jet-format';

export const PAGE_TYPE_DATA = 0x01;
export const PAGE_TYPE_TABLE_DEFINITION = 0x02;
export const PAGE_TYPE_USAGE_MAP = 0x05;

/** A row's slot in a page stores its offset in the low bits and two flags above them. */
export const ROW_OFFSET_MASK = 0x1fff;
/**
 * Set on a deleted row, and also on the copy of a row that was moved to another page: either way
 * a scan of the page must pass over it. (mdbtools calls this bit "lookup" and reads such rows.)
 */
export const ROW_SKIP = 0x8000;
/** The row was moved: what is stored here is the page and slot of its new place. */
export const ROW_MOVED = 0x4000;

/** The whole database in memory, decoded, with the lookups every reader needs. */
export class DatabaseFile {
  readonly view: DataView;
  /** Whole pages in the file; a trailing fragment is not counted. */
  readonly pageCount: number;

  constructor(
    readonly bytes: Uint8Array<ArrayBuffer>,
    readonly format: JetFormat,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pageCount = Math.floor(bytes.length / format.pageSize);
  }

  hasPage(page: number): boolean {
    return page >= 0 && page < this.pageCount;
  }

  /** File offset of a page. Throws 'damaged' for a page the file does not have. */
  pageStart(page: number): number {
    if (!this.hasPage(page)) throw damaged(`it refers to page ${page}, which the file does not have`);
    return page * this.format.pageSize;
  }

  /** File offset of a page that must be of the given type. */
  typedPageStart(page: number, type: number): number {
    const start = this.pageStart(page);
    if (this.bytes[start] !== type) {
      throw damaged(`page ${page} is of type ${this.bytes[start]} where type ${type} was expected`);
    }
    return start;
  }

  /**
   * File offsets [start, end) of the row in `slot` of a page laid out like a data page. Rows are
   * packed from the end of the page backwards, so a row ends where the slot before it starts.
   */
  rowSpan(page: number, slot: number): { start: number; end: number } {
    const pageStart = this.pageStart(page);
    const { dataPage, pageSize } = this.format;
    if (slot >= this.view.getUint16(pageStart + dataPage.rowCount, true)) {
      throw damaged(`page ${page} has no row ${slot}`);
    }
    const slotAt = pageStart + dataPage.rowOffsets + slot * 2;
    const start = this.view.getUint16(slotAt, true) & ROW_OFFSET_MASK;
    const end = slot === 0 ? pageSize : this.view.getUint16(slotAt - 2, true) & ROW_OFFSET_MASK;
    if (start > end || end > pageSize) throw damaged(`row ${slot} of page ${page} has impossible bounds`);
    return { start: pageStart + start, end: pageStart + end };
  }

  /** Where a row pointer leads: its low byte is the slot, the rest the page. */
  pointedRow(pointer: number): { start: number; end: number } {
    return this.rowSpan(Math.floor(pointer / 256), pointer % 256);
  }
}

import { damaged } from './access-error';
import { PAGE_TYPE_USAGE_MAP, type DatabaseFile } from './database-file';

/** The bitmap follows in the same row and covers pages from a stated first page. */
const MAP_INLINE = 0;
/** The row lists pages of type 5, each a bitmap for the next stretch of the file. */
const MAP_REFERENCE = 1;
const MAP_PAGE_HEADER = 4;

function addPages(bytes: Uint8Array, start: number, end: number, firstPage: number, pages: number[]): void {
  for (let at = start; at < end; at++) {
    const byte = bytes[at];
    if (byte === 0) continue;
    for (let bit = 0; bit < 8; bit++) {
      if (byte & (1 << bit)) pages.push(firstPage + (at - start) * 8 + bit);
    }
  }
}

/**
 * The page numbers a usage map lists, ascending. A table definition points to the map of the
 * pages that hold its rows; `pointer` is that row pointer.
 */
export function pagesInUsageMap(file: DatabaseFile, pointer: number): number[] {
  const { bytes, view, format } = file;
  const row = file.pointedRow(pointer);
  const pages: number[] = [];
  if (row.end - row.start < 5) return pages;

  const kind = bytes[row.start];
  if (kind === MAP_INLINE) {
    addPages(bytes, row.start + 5, row.end, view.getUint32(row.start + 1, true), pages);
  } else if (kind === MAP_REFERENCE) {
    const pagesPerMap = (format.pageSize - MAP_PAGE_HEADER) * 8;
    for (let at = row.start + 1, index = 0; at + 4 <= row.end; at += 4, index++) {
      const mapPage = view.getUint32(at, true);
      if (mapPage === 0) continue;
      const start = file.typedPageStart(mapPage, PAGE_TYPE_USAGE_MAP);
      addPages(bytes, start + MAP_PAGE_HEADER, start + format.pageSize, index * pagesPerMap, pages);
    }
  } else {
    throw damaged(`a page map is of unknown kind ${kind}`);
  }
  return pages;
}

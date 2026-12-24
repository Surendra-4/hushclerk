import type { ByteSpan } from './long-value';
import type { TextDecoding } from './text';

/** What this package needs from a column's properties. */
export interface ColumnProperties {
  /** TextFormat is 1: the long text is HTML. */
  richText: boolean;
  /** For a calculated column, the StorageType code of its result. */
  resultType: number | undefined;
}

const SIGNATURE_LENGTH = 4;
const CHUNK_HEADER = 6;
const CHUNK_NAMES = 0x80;
const CHUNK_COLUMN = 0x01;
/** A value entry is: length, a flag byte, a type byte, the index of its name, the data length, the data. */
const VALUE_HEADER = 8;
const RICH_TEXT = 1;

/**
 * Reads the column properties out of a table's property blob (the LvProp field of its catalog
 * row). The blob is a signature, "MR2\0" or "KKD\0" in Access 97, then chunks: one listing every
 * property name, then one per column with (name index, value) pairs. Keys of the result are
 * lower-cased column names. Anything that does not parse is left out: properties only refine how
 * values are shown.
 */
export function readColumnProperties(blob: ByteSpan, names: TextDecoding): Map<string, ColumnProperties> {
  const { bytes, end } = blob;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const properties = new Map<string, ColumnProperties>();
  let propertyNames: string[] = [];

  const name = (at: number, limit: number): { text: string; next: number } | undefined => {
    if (at + 2 > limit) return undefined;
    const length = view.getUint16(at, true);
    if (at + 2 + length > limit) return undefined;
    return { text: names(bytes, at + 2, at + 2 + length), next: at + 2 + length };
  };

  let at = blob.start + SIGNATURE_LENGTH;
  while (at + CHUNK_HEADER <= end) {
    const chunkEnd = at + view.getUint32(at, true);
    const kind = view.getUint16(at + 4, true);
    if (chunkEnd <= at + CHUNK_HEADER - 1 || chunkEnd > end) break;
    let inner = at + CHUNK_HEADER;

    if (kind === CHUNK_NAMES) {
      propertyNames = [];
      for (let entry = name(inner, chunkEnd); entry !== undefined; entry = name(entry.next, chunkEnd)) {
        propertyNames.push(entry.text);
      }
    } else if (kind === CHUNK_COLUMN && inner + 4 <= chunkEnd) {
      const nameBlockEnd = inner + view.getUint32(inner, true);
      const column = name(inner + 4, Math.min(nameBlockEnd, chunkEnd));
      inner = nameBlockEnd;
      const found: ColumnProperties = { richText: false, resultType: undefined };
      while (column !== undefined && inner + VALUE_HEADER <= chunkEnd) {
        const valueEnd = inner + view.getUint16(inner, true);
        const property = propertyNames[view.getUint16(inner + 4, true)];
        const size = view.getUint16(inner + 6, true);
        if (valueEnd <= inner || valueEnd > chunkEnd) break;
        if (size >= 1 && inner + VALUE_HEADER + size <= valueEnd) {
          const first = bytes[inner + VALUE_HEADER];
          if (property === 'TextFormat') found.richText = first === RICH_TEXT;
          else if (property === 'ResultType') found.resultType = first;
        }
        inner = valueEnd;
      }
      if (column !== undefined) properties.set(column.text.toLowerCase(), found);
    }
    at = chunkEnd;
  }
  return properties;
}

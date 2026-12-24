import type { AccessCell } from './api';
import { byteSize } from './byte-size';
import type { CatalogEntry } from './catalog';
import { cellReader, type ComplexValues } from './cells';
import type { DatabaseFile } from './database-file';
import { longValueLength, readLongValue, type ByteSpan } from './long-value';
import { StorageType, readTableDefinition, type ColumnDefinition, type TableDefinition } from './table-definition';
import { TableReader, type Field } from './table-reader';
import type { TextDecoding } from './text';

/**
 * Attachment and multi-value columns ("complex" columns, new in .accdb) keep their values in a
 * hidden table of their own. A row of the visible table holds only an id; the hidden table has a
 * row per value, tagged with that id. MSysComplexColumns says which hidden table serves which
 * column, and which system "type table" lists the value columns.
 *
 * `version-history` is the hidden companion of a long text column that keeps its past values; the
 * column itself is not something Access shows.
 */
export type ComplexKind = 'attachment' | 'multi-value' | 'version-history';

export interface ComplexColumn {
  kind: ComplexKind;
  values: ComplexValues;
}

const COMPLEX_COLUMNS_TABLE = 'msyscomplexcolumns';
const ATTACHMENT_TYPE_TABLE = 'msyscomplextype_attachment';
const VERSION_HISTORY_PREFIX = 'msyscomplextypevh_';
const SEPARATOR = '; ';

/** An attachment's data starts with: whether it is deflated, its length once inflated, and (if not deflated) the length of its own header. */
const ATTACHMENT_PREFIX = 12;
const ATTACHMENT_DEFLATED = 1;
/** That header is three 32-bit fields and the file extension in UTF-16 with a terminator. */
const ATTACHMENT_HEADER_FIXED = 12;

interface AttachmentData {
  /** Length of the header plus the file, before deflating. */
  length: number;
  /** Known only when the data is not deflated. */
  headerLength: number | undefined;
}

type FlatCell = AccessCell | AttachmentData;

function isAttachmentData(cell: FlatCell): cell is AttachmentData {
  return typeof cell === 'object' && cell !== null && !(cell instanceof Date);
}

function shown(cell: FlatCell): string {
  if (cell instanceof Date) return cell.toISOString().slice(0, 19).replace('T', ' ');
  return isAttachmentData(cell) || cell === null ? '' : String(cell);
}

export class ComplexColumns {
  private links: Map<number, { flatTable: number; typeTable: number }> | undefined;

  constructor(
    private readonly file: DatabaseFile,
    private readonly catalog: readonly CatalogEntry[],
    private readonly names: TextDecoding,
    private readonly textFor: (column: ColumnDefinition) => TextDecoding,
  ) {}

  /** What a complex column holds and how to look its values up, or undefined when the database does not say. */
  find(column: ColumnDefinition): ComplexColumn | undefined {
    const link = this.linkOf(column.complexId);
    const typeEntry = link && this.catalog.find((entry) => entry.page === link.typeTable);
    if (link === undefined || typeEntry === undefined) return undefined;

    const typeName = typeEntry.name.toLowerCase();
    if (typeName.startsWith(VERSION_HISTORY_PREFIX)) return { kind: 'version-history', values: () => null };
    const kind = typeName === ATTACHMENT_TYPE_TABLE ? 'attachment' : 'multi-value';

    let values: Map<number, string> | undefined;
    let failure: unknown;
    return {
      kind,
      values: (id) => {
        if (values === undefined && failure === undefined) {
          try {
            values = this.load(link.flatTable, link.typeTable, kind);
          } catch (error) {
            failure = error;
          }
        }
        // A damaged hidden table fails every cell of the column the same way, without being read again.
        if (values === undefined) throw failure;
        return values.get(id) ?? null;
      },
    };
  }

  private linkOf(complexId: number): { flatTable: number; typeTable: number } | undefined {
    if (this.links === undefined) {
      this.links = new Map();
      const entry = this.catalog.find((candidate) => candidate.name.toLowerCase() === COMPLEX_COLUMNS_TABLE);
      if (entry !== undefined) {
        const definition = readTableDefinition(this.file, entry.page, this.names);
        const rows = this.rows(definition, ['complexid', 'flattableid', 'complextypeobjectid']);
        for (const [id, flatTable, typeTable] of rows) {
          if (typeof id === 'number' && typeof flatTable === 'number' && typeof typeTable === 'number') {
            this.links.set(id, { flatTable, typeTable });
          }
        }
      }
    }
    return this.links.get(complexId);
  }

  /** Every row of a table, as the named columns in the order given; a column the table lacks reads as Null. */
  private rows(definition: TableDefinition, wanted: readonly string[], special?: Field<FlatCell>): FlatCell[][] {
    const fields: Field<FlatCell>[] = [];
    const places = wanted.map((name) => {
      const column = definition.columns.find((candidate) => candidate.name.toLowerCase() === name);
      if (column === undefined) return -1;
      fields.push(
        special?.column === column ? special : { column, read: cellReader(this.file, column, this.textFor(column)) },
      );
      return fields.length - 1;
    });
    const reader = new TableReader<FlatCell>(this.file, definition, fields, null);
    return reader.read(0, reader.rowCount).map((row) => places.map((place) => (place < 0 ? null : row[place])));
  }

  /** Reads a hidden table once and gathers what each id stands for. */
  private load(flatTable: number, typeTable: number, kind: ComplexKind): Map<number, string> {
    const definition = readTableDefinition(this.file, flatTable, this.names);
    const typeColumns = new Set(
      readTableDefinition(this.file, typeTable, this.names).columns.map((column) => column.name.toLowerCase()),
    );
    // Besides the value columns named by the type table, the hidden table has its own key and
    // the column that carries the owning row's id. Access marks the latter with a flag.
    const others = definition.columns.filter((column) => !typeColumns.has(column.name.toLowerCase()));
    const key =
      others.find((column) => column.complexKey) ??
      others.find((column) => column.type === StorageType.LongInteger && !column.autoNumber);
    const items = new Map<number, string[]>();
    if (key === undefined) return new Map();

    const add = (id: FlatCell, item: string): void => {
      if (typeof id !== 'number' || item === '') return;
      const list = items.get(id);
      if (list === undefined) items.set(id, [item]);
      else list.push(item);
    };
    const keyName = key.name.toLowerCase();

    if (kind === 'attachment') {
      const data = definition.columns.find((column) => column.name.toLowerCase() === 'filedata');
      const rows = this.rows(definition, [keyName, 'filename', 'filetype', 'filedata'], data && this.attachmentData(data));
      for (const [id, name, type, stored] of rows) {
        const size = isAttachmentData(stored) ? attachmentSize(stored, shown(type)) : undefined;
        add(id, size === undefined ? shown(name) : `${shown(name)} (${byteSize(size)})`);
      }
    } else {
      const value = definition.columns.find((column) => typeColumns.has(column.name.toLowerCase()));
      if (value === undefined) return new Map();
      for (const [id, item] of this.rows(definition, [keyName, value.name.toLowerCase()])) add(id, shown(item));
    }
    return new Map(Array.from(items, ([id, list]) => [id, list.join(SEPARATOR)]));
  }

  /** Reads just the start of an attachment's data: enough to know the size of the file inside. */
  private attachmentData(column: ColumnDefinition): Field<FlatCell> {
    const { file } = this;
    const span: ByteSpan = { bytes: file.bytes, start: 0, end: 0 };
    return {
      column,
      read: (start, length) => {
        if (longValueLength(file, start, length) < ATTACHMENT_PREFIX) return null;
        readLongValue(file, start, length, span, ATTACHMENT_PREFIX);
        if (span.end - span.start < ATTACHMENT_PREFIX) return null;
        const view = new DataView(span.bytes.buffer, span.bytes.byteOffset + span.start, ATTACHMENT_PREFIX);
        const deflated = view.getUint32(0, true) === ATTACHMENT_DEFLATED;
        return { length: view.getUint32(4, true), headerLength: deflated ? undefined : view.getUint32(8, true) };
      },
    };
  }
}

/** Size of the attached file itself: what is stored, less the header that precedes it. */
function attachmentSize(data: AttachmentData, fileType: string): number {
  const header = data.headerLength ?? ATTACHMENT_HEADER_FIXED + (fileType.length + 1) * 2;
  return header <= data.length ? data.length - header : data.length;
}

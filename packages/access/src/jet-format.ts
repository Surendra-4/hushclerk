/**
 * Where things are in each generation of the file format. There are two layouts: Jet 3
 * (Access 97) with 2 KB pages and text in a Windows code page, and Jet 4 (Access 2000 onwards,
 * including every .accdb) with 4 KB pages and UTF-16 text. Offsets follow the mdbtools HACKING
 * document and Jackcess's JetFormat.
 */
export interface JetFormat {
  readonly pageSize: number;
  /** Text and names are single-byte or double-byte code-page text, not UTF-16. */
  readonly codePageText: boolean;
  readonly header: {
    /** Length of the part of page 0, from HEADER_MASK_START, that is RC4-masked with a fixed key. */
    readonly maskedLength: number;
    readonly passwordLength: number;
    /** A double holding the creation date; its integer part masks the password. Absent in Jet 3. */
    readonly creationDate: number | undefined;
  };
  readonly tableDefinition: {
    readonly rowCount: number;
    readonly variableColumnCount: number;
    readonly columnCount: number;
    readonly indexCount: number;
    /** Row and page of the usage map listing the table's data pages. */
    readonly ownedPages: number;
    readonly indexEntries: number;
    readonly indexEntrySize: number;
  };
  readonly column: {
    readonly size: number;
    readonly number: number;
    readonly variableIndex: number;
    readonly codePage: number | undefined;
    readonly flags: number;
    readonly extraFlags: number | undefined;
    readonly fixedOffset: number;
    readonly length: number;
  };
  readonly dataPage: {
    readonly rowCount: number;
    readonly rowOffsets: number;
  };
  /** Bytes of a row's column count, of each variable-column offset, and of a name's length prefix. */
  readonly countSize: 1 | 2;
}

export const HEADER_MASK_START = 0x18;
export const CODE_PAGE_OFFSET = 0x3c;
export const ENCODING_KEY_OFFSET = 0x3e;
export const PASSWORD_OFFSET = 0x42;

/** Numeric columns keep precision and scale, and complex columns their id, at these offsets of a Jet 4 column entry. */
export const COLUMN_PRECISION = 11;
export const COLUMN_SCALE = 12;
export const COLUMN_COMPLEX_ID = 11;

const JET3: JetFormat = {
  pageSize: 2048,
  codePageText: true,
  header: { maskedLength: 126, passwordLength: 20, creationDate: undefined },
  tableDefinition: {
    rowCount: 12,
    variableColumnCount: 23,
    columnCount: 25,
    indexCount: 31,
    ownedPages: 35,
    indexEntries: 43,
    indexEntrySize: 8,
  },
  column: {
    size: 18,
    number: 1,
    variableIndex: 3,
    codePage: 11,
    flags: 13,
    extraFlags: undefined,
    fixedOffset: 14,
    length: 16,
  },
  dataPage: { rowCount: 8, rowOffsets: 10 },
  countSize: 1,
};

const JET4: JetFormat = {
  pageSize: 4096,
  codePageText: false,
  header: { maskedLength: 128, passwordLength: 40, creationDate: 0x72 },
  tableDefinition: {
    rowCount: 16,
    variableColumnCount: 43,
    columnCount: 45,
    indexCount: 51,
    ownedPages: 55,
    indexEntries: 63,
    indexEntrySize: 12,
  },
  column: {
    size: 25,
    number: 5,
    variableIndex: 7,
    codePage: undefined,
    flags: 15,
    extraFlags: 16,
    fixedOffset: 21,
    length: 23,
  },
  dataPage: { rowCount: 12, rowOffsets: 14 },
  countSize: 2,
};

/**
 * The version byte names the oldest Access that can open the file, not the one that wrote it:
 * Access 365 still writes 2 unless a table uses a newer field type. 4 was reserved for Access
 * 2013, which wrote the 2010 format.
 */
const VERSIONS: readonly { format: JetFormat; label: string }[] = [
  { format: JET3, label: 'Access 97 (.mdb)' },
  { format: JET4, label: 'Access 2000–2003 (.mdb)' },
  { format: JET4, label: 'Access 2007 or later (.accdb)' },
  { format: JET4, label: 'Access 2010 or later (.accdb)' },
  { format: JET4, label: 'Access 2013 or later (.accdb)' },
  { format: JET4, label: 'Access 2016 or later (.accdb)' },
  { format: JET4, label: 'Access 2019 or later (.accdb)' },
];

/** First version whose files are .accdb: they encrypt with Office's schemes and may hold complex columns. */
export const FIRST_ACCDB_VERSION = 2;

/** The layout and name of a format version, or undefined for a version this package does not know. */
export function formatOfVersion(version: number): { format: JetFormat; label: string } | undefined {
  return VERSIONS[version];
}

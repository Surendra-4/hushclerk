import { describe, expect, it } from 'vitest';
import { readSpreadsheet, writeCsv, type CellValue } from '../src/index';

/** The rows read from delimited text given as a string (UTF-8) or as the bytes of a file. */
async function rowsOf(content: string | Uint8Array<ArrayBuffer>): Promise<string[][]> {
  const [sheet] = await readSpreadsheet(new Blob([content]), 'data.csv');
  return sheet.rows;
}

function bytes(...parts: (string | number)[]): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(parts.flatMap((part) => (typeof part === 'number' ? [part] : [...Buffer.from(part, 'latin1')])));
}

describe('readSpreadsheet, given delimited text', () => {
  it('returns one sheet named after the file', async () => {
    const names = ['Employees 2026.csv', 'C:\\Users\\me\\Desktop\\list.final.tsv', '/tmp/export/no-extension', '.csv', ''];

    const sheets = await Promise.all(names.map((name) => readSpreadsheet(new Blob(['a,b\n']), name)));

    expect(sheets.map((result) => result.map((sheet) => sheet.name))).toEqual([
      ['Employees 2026'],
      ['list.final'],
      ['no-extension'],
      ['Sheet1'],
      ['Sheet1'],
    ]);
  });

  it('detects a comma, semicolon, tab or pipe delimiter', async () => {
    expect(await rowsOf('name,id\nRamesh,1\nZoë,2\n')).toEqual([['name', 'id'], ['Ramesh', '1'], ['Zoë', '2']]);
    // Excel writes semicolons where the comma is the decimal separator.
    expect(await rowsOf('Name;Salary\r\nRamesh;1234,50\r\nZoë;99,90\r\n')).toEqual([
      ['Name', 'Salary'],
      ['Ramesh', '1234,50'],
      ['Zoë', '99,90'],
    ]);
    expect(await rowsOf('name\tnote\nRamesh\tx, y; z\nZoë\tw\n')).toEqual([['name', 'note'], ['Ramesh', 'x, y; z'], ['Zoë', 'w']]);
    expect(await rowsOf('a|b|c\n1|2|3\n')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
  });

  it('is not misled by other delimiters inside quoted fields', async () => {
    expect(await rowsOf('"Kumar, Ramesh";001;"a|b"\n"Åström, Zoë";002;"c|d"\n')).toEqual([
      ['Kumar, Ramesh', '001', 'a|b'],
      ['Åström, Zoë', '002', 'c|d'],
    ]);
    // Read with commas, the quoted lines fall apart into more two-field rows than the table has rows.
    expect(await rowsOf('1|"a,\nb,\nc"|x\n2|"d,\ne,\nf"|y\n')).toEqual([
      ['1', 'a,\nb,\nc', 'x'],
      ['2', 'd,\ne,\nf', 'y'],
    ]);
  });

  it('reads a table under a title line and between blank lines', async () => {
    expect(await rowsOf('Staff list, March\n\nname;id\nRamesh;1\nZoë;2\n')).toEqual([
      ['Staff list, March'],
      [],
      ['name', 'id'],
      ['Ramesh', '1'],
      ['Zoë', '2'],
    ]);
  });

  it('reads text without any delimiter as one column', async () => {
    expect(await rowsOf('only\none\ncolumn\n')).toEqual([['only'], ['one'], ['column']]);
  });

  it('takes the delimiter from a first line "sep=" and leaves that line out', async () => {
    expect(await rowsOf('sep=;\r\nx,y;z\r\n1,2;3\r\n')).toEqual([['x,y', 'z'], ['1,2', '3']]);
    expect(await rowsOf('sep=|\na|b\n')).toEqual([['a', 'b']]);
  });

  it('reads quoted fields with delimiters, doubled quotes and line breaks inside', async () => {
    expect(await rowsOf('a,"b ""quoted"", with comma","multi\r\nline\nfield"\r\n"",x,"closed"then more\r\n')).toEqual([
      ['a', 'b "quoted", with comma', 'multi\r\nline\nfield'],
      ['', 'x', 'closedthen more'],
    ]);
    expect(await rowsOf('5" pipe,x\ny,"never closed\nto the end')).toEqual([['5" pipe', 'x'], ['y', 'never closed\nto the end']]);
  });

  it('ends a row at CRLF, LF or CR, with or without one after the last row', async () => {
    expect(await rowsOf('a,b\r\nc,d\ne,f\rg,h')).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h']]);
    expect(await rowsOf('a,b\r\n')).toEqual([['a', 'b']]);
  });

  it('keeps a blank line as an empty row, and drops empty fields and rows at the end', async () => {
    expect(await rowsOf('a,b,,\n\n1,,,\n,,x,\n,,,\n\n')).toEqual([['a', 'b'], [], ['1'], ['', '', 'x']]);
    expect(await rowsOf('')).toEqual([]);
  });

  it('decodes UTF-8 with and without a byte-order mark', async () => {
    const text = 'Zoë,€5\n李,😀\n';

    expect(await rowsOf(text)).toEqual([['Zoë', '€5'], ['李', '😀']]);
    expect(await rowsOf(Uint8Array.from([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)]))).toEqual([
      ['Zoë', '€5'],
      ['李', '😀'],
    ]);
  });

  it('decodes UTF-16 of either byte order by its byte-order mark', async () => {
    // What Excel saves as "Unicode Text": UTF-16LE with a mark, tab-delimited.
    const littleEndian = Buffer.from('\ufeffZoë\t€5\r\n李\t😀\r\n', 'utf16le');
    const bigEndian = Buffer.from(littleEndian).swap16();

    expect(await rowsOf(Uint8Array.from(littleEndian))).toEqual([['Zoë', '€5'], ['李', '😀']]);
    expect(await rowsOf(Uint8Array.from(bigEndian))).toEqual([['Zoë', '€5'], ['李', '😀']]);
  });

  it('decodes anything else as Windows-1252', async () => {
    // 0x80 is the euro sign and 0x93, 0x94 are curly quotes in Windows-1252, unlike in Latin-1.
    const file = bytes('Zo', 0xeb, ';', 0x80, '5\r\nd', 0xe9, 'j', 0xe0, ';', 0x93, 'x', 0x94, '\r\n');

    expect(await rowsOf(file)).toEqual([['Zoë', '€5'], ['déjà', '“x”']]);
  });

  it('rejects a file that is not text', async () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);

    await expect(readSpreadsheet(new Blob([png]), 'photo.csv')).rejects.toMatchObject({
      name: 'SheetError',
      code: 'unsupported-format',
    });
  });

  describe('reading back what writeCsv wrote', () => {
    const columns = [{ header: 'text' }, { header: 'more' }, { header: 'n' }];
    const rows: CellValue[][] = [
      ['plain', 'with, comma', 1],
      ['semi;colon', 'tab\there', -2.5],
      ['say "hi"', 'line\nbreak and\r\nanother', true],
      [' padded ', '', new Date(Date.UTC(2024, 1, 29))],
      ['=SUM(A1)', "'apostrophe", new Date(Date.UTC(2024, 1, 29, 8, 9, 10))],
      ['Zoë 李 😀', '|pipe|', null],
    ];
    const asRead = [
      ['text', 'more', 'n'],
      ['plain', 'with, comma', '1'],
      ['semi;colon', 'tab\there', '-2.5'],
      ['say "hi"', 'line\nbreak and\r\nanother', 'TRUE'],
      [' padded ', '', '2024-02-29'],
      ['=SUM(A1)', "'apostrophe", '2024-02-29 08:09:10'],
      ['Zoë 李 😀', '|pipe|'],
    ];

    it.each([
      { delimiter: ',', bom: true },
      { delimiter: ',', bom: false },
      { delimiter: ';', bom: true },
      { delimiter: ';', bom: false },
      { delimiter: '\t', bom: true },
      { delimiter: '\t', bom: false },
    ] as const)('gives the same rows for delimiter $delimiter, byte-order mark $bom', async (options) => {
      const csv = await writeCsv({ columns, rows }, options);

      expect(await readSpreadsheet(csv, 'round-trip.csv')).toEqual([{ name: 'round-trip', rows: asRead }]);
    });
  });
});

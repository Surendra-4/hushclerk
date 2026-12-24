import { describe, expect, it } from 'vitest';
import { writeXlsx, type CellValue, type SheetInput } from '../src/index';
import {
  hasFileCommand,
  hasLibreOffice,
  hasOpenpyxl,
  hasSchemas,
  hasXmllint,
  libreOfficeRows,
  openpyxlSheets,
  saveScratch,
  schemaViolations,
  sniffedType,
  wellFormedParts,
  type OracleCell,
} from './support';

function utc(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second));
}

/** A sheet with every column type, values that fit their column and values that do not. */
const staff: SheetInput = {
  name: 'Staff & pay',
  columns: [
    { header: 'Employee ID', type: 'text' },
    { header: 'Name' },
    { header: 'Salary', type: 'number' },
    { header: 'Active', type: 'boolean' },
    { header: 'Joined', type: 'date' },
    { header: 'Last seen', type: 'datetime' },
    { header: 'Note', width: 40 },
  ],
  rows: [
    ['00123', 'Ramesh Kumar', 45000.5, true, utc(2019, 4, 1), utc(2026, 11, 30, 18, 5, 9), '  padded  '],
    [124, "Zoë O'Brien <zoe@example.com>", '1200', 'FALSE', utc(2024, 2, 29), utc(2000, 1, 1), 'two\r\nlines'],
    [null, '李小龍 & co', 'n/a', null, null, null, null],
  ],
};

/** A sheet without column types: every value is written by its own type. */
const untyped: SheetInput = {
  name: 'By value',
  columns: [{ header: 'Value' }],
  rows: [[0], [-17], [1234567.891], [0.1 + 0.2], [true], [false], [utc(2020, 5, 17)], [utc(2020, 5, 17, 6, 7, 8)], ['00123']],
};

/** A sheet full of what could break the markup, in a sheet name and headers that could too. */
const awkward: SheetInput = {
  name: '<Sheet> & "quotes"',
  columns: [{ header: '<b>&</b>' }, { header: '\u0001' }],
  rows: [
    ['<row r="1">', '&amp; &#0; &bogus;', ']]>', '<!-- -->', '<?pi?>'],
    ['nul \u0000 bell \u0007 escape \u001b', 'lone \ud83d surrogate', '\ufffe \uffff', '_x0000_', ' \t\n '],
    ['"quotes" and \'apostrophes\'', 'κόσμε 😀 表', 'a'.repeat(40_000), -1.5e-7, new Date(Date.UTC(1850, 0, 1))],
  ],
};

function text(value: string, bold = false): OracleCell {
  return { value, type: 's', format: 'General', bold };
}

function number(value: number): OracleCell {
  return { value, type: 'n', format: 'General', bold: false };
}

function boolean(value: boolean): OracleCell {
  return { value, type: 'b', format: 'General', bold: false };
}

function date(value: string): OracleCell {
  return { value, type: 'd', format: value.endsWith('T00:00:00') ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm:ss', bold: false };
}

const blank: OracleCell = { value: null, type: 'n', format: 'General', bold: false };

describe.skipIf(!hasOpenpyxl)('a workbook from writeXlsx, loaded by openpyxl', () => {
  it('has the values and types that were written, a bold frozen header and the column widths', async () => {
    const path = await saveScratch('openpyxl-typed.xlsx', await writeXlsx([staff, untyped]));

    const [typedSheet, untypedSheet] = openpyxlSheets(path);

    expect(typedSheet.name).toBe('Staff & pay');
    expect(typedSheet.frozen).toBe('A2');
    expect(typedSheet.rows).toEqual([
      ['Employee ID', 'Name', 'Salary', 'Active', 'Joined', 'Last seen', 'Note'].map((header) => text(header, true)),
      [
        text('00123'),
        text('Ramesh Kumar'),
        number(45000.5),
        boolean(true),
        date('2019-04-01T00:00:00'),
        date('2026-11-30T18:05:09'),
        text('  padded  '),
      ],
      [
        text('124'),
        text("Zoë O'Brien <zoe@example.com>"),
        number(1200),
        boolean(false),
        date('2024-02-29T00:00:00'),
        { ...date('2000-01-01T00:00:00'), format: 'yyyy-mm-dd hh:mm:ss' },
        text('two\nlines'),
      ],
      [blank, text('李小龍 & co'), text('n/a'), blank, blank, blank, blank],
    ]);
    // Fitted to the longest of header and values plus padding, never under 8; "Note" was given.
    expect(typedSheet.widths).toEqual({ A: 13, B: 31, C: 9, D: 8, E: 12, F: 21, G: 40 });

    expect(untypedSheet.name).toBe('By value');
    expect(untypedSheet.frozen).toBe('A2');
    expect(untypedSheet.rows).toEqual([
      [text('Value', true)],
      [number(0)],
      [number(-17)],
      [number(1234567.891)],
      [number(0.1 + 0.2)],
      [boolean(true)],
      [boolean(false)],
      [date('2020-05-17T00:00:00')],
      [date('2020-05-17T06:07:08')],
      [text('00123')],
    ]);
  });

  it('has a date as its column says to show it, with the time of day it was given either way', async () => {
    const path = await saveScratch(
      'openpyxl-dates.xlsx',
      await writeXlsx([
        {
          name: 'Dates',
          columns: [{ header: 'Day', type: 'date' }, { header: 'Moment', type: 'datetime' }, { header: 'Text', type: 'text' }],
          rows: [
            [utc(2024, 2, 29, 13, 30), utc(2024, 2, 29), utc(2024, 2, 29, 13, 30)],
            [utc(1900, 1, 1), utc(1900, 2, 28, 12), utc(2024, 2, 29)],
          ],
        },
      ]),
    );

    const [sheet] = openpyxlSheets(path);
    expect(sheet.rows.slice(1)).toEqual([
      [
        { ...date('2024-02-29T13:30:00'), format: 'yyyy-mm-dd' },
        { ...date('2024-02-29T00:00:00'), format: 'yyyy-mm-dd hh:mm:ss' },
        text('2024-02-29 13:30:00'),
      ],
      // The first two months of 1900, which Excel numbers as if 1900 had a 29 February.
      [date('1900-01-01T00:00:00'), date('1900-02-28T12:00:00'), text('2024-02-29')],
    ]);
  });

  it('has numbers of every size as the same numbers', async () => {
    const numbers = [1e21, 5e-7, -1.5e300, 123456789012345, 0.1, 2 ** 53, -0];
    const path = await saveScratch(
      'openpyxl-numbers.xlsx',
      await writeXlsx([{ name: 'Numbers', columns: [{ header: 'n' }], rows: numbers.map((value) => [value]) }]),
    );

    const [sheet] = openpyxlSheets(path);
    expect(sheet.rows.slice(1).map(([cell]) => cell.value)).toEqual([1e21, 5e-7, -1.5e300, 123456789012345, 0.1, 2 ** 53, 0]);
  });

  it('has the sheets under their legal names, in order', async () => {
    const names = ['Q1/Q2: [draft]', 'q1_q2_ _draft_', "'It''s'", 'Ünïcödé 表', 'History'];
    const sheets = names.map((name): SheetInput => ({ name, columns: [{ header: 'h' }], rows: [] }));
    const path = await saveScratch('openpyxl-names.xlsx', await writeXlsx(sheets));

    expect(openpyxlSheets(path).map((sheet) => sheet.name)).toEqual([
      'Q1_Q2_ _draft_',
      'q1_q2_ _draft_ (2)',
      "It''s",
      'Ünïcödé 表',
      'History_',
    ]);
  });
});

describe.skipIf(!hasXmllint)('a workbook from writeXlsx, part by part', () => {
  it('is well-formed XML that xmllint parses, whatever the text in it', async () => {
    const path = await saveScratch('xmllint.xlsx', await writeXlsx([awkward, untyped]));

    expect(wellFormedParts(path)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
  });
});

describe.skipIf(!hasSchemas)('a workbook from writeXlsx, against the schemas of ECMA-376', () => {
  it('is valid in every part: content types, relationships, workbook, styles and sheets', async () => {
    const path = await saveScratch('schemas.xlsx', await writeXlsx([staff, untyped, awkward]));

    expect(schemaViolations(path)).toEqual([]);
  });
});

describe.skipIf(!hasLibreOffice)('a workbook from writeXlsx, converted to CSV by LibreOffice', () => {
  it('shows the content that was written', async () => {
    const escapes: SheetInput = {
      name: 'Escapes',
      columns: [{ header: 'Text' }],
      rows: [['_x000D_ is text'], ['_x005F_x0041_'], ['a\u0000b'], ['dos\r\nline']],
    };
    const path = await saveScratch('libreoffice.xlsx', await writeXlsx([staff, untyped, escapes]));

    expect(libreOfficeRows(path)).toEqual({
      'Staff & pay': [
        ['Employee ID', 'Name', 'Salary', 'Active', 'Joined', 'Last seen', 'Note'],
        ['00123', 'Ramesh Kumar', '45000.5', 'TRUE', '2019-04-01', '2026-11-30 18:05:09', '  padded  '],
        ['124', "Zoë O'Brien <zoe@example.com>", '1200', 'FALSE', '2024-02-29', '2000-01-01 00:00:00', 'two\nlines'],
        ['', '李小龍 & co', 'n/a', '', '', '', ''],
      ],
      'By value': [
        ['Value'],
        ['0'],
        ['-17'],
        ['1234567.891'],
        ['0.3'],
        ['TRUE'],
        ['FALSE'],
        ['2020-05-17'],
        ['2020-05-17 06:07:08'],
        ['00123'],
      ],
      Escapes: [['Text'], ['_x000D_ is text'], ['_x005F_x0041_'], ['ab'], ['dos\nline']],
    });
  }, 300_000);
});

describe.skipIf(!hasFileCommand)('a workbook from writeXlsx, sniffed by libmagic', () => {
  it('is recognised as an Excel workbook, however many sheets and rows it has', async () => {
    const rows = Array.from({ length: 5000 }, (_, index): CellValue[] => [index, `row ${index}`, index % 2 === 0]);
    const sheets = Array.from(
      { length: 60 },
      (_, index): SheetInput => ({
        name: `Sheet number ${index + 1}`,
        columns: [{ header: 'n' }, { header: 'text' }, { header: 'even' }],
        rows: index === 0 ? rows : [],
      }),
    );
    const path = await saveScratch('sniffed.xlsx', await writeXlsx(sheets));

    expect(sniffedType(path)).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
});

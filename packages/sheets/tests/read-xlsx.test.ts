import { createZip, openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { readSpreadsheet } from '../src/index';
import { expectedSheets, fixture, utf8 } from './support';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const PACKAGE_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const DOCUMENT_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function archive(files: Record<string, string>): Promise<Blob> {
  return createZip(Object.entries(files).map(([name, text]) => ({ name, data: utf8(text), compress: true })));
}

function rootRelationship(target: string): string {
  return (
    `<Relationships xmlns="${PACKAGE_RELS}">` +
    `<Relationship Id="rId1" Type="${DOCUMENT_RELS}/officeDocument" Target="${target}"/>` +
    '</Relationships>'
  );
}

interface Markup {
  /** Content of `sheetData`. */
  rows: string;
  /** Content of `cellXfs`: one `xf` for each cell format. */
  cellFormats?: string;
  /** The `numFmts` element, when there are custom number formats. */
  numberFormats?: string;
  /** Content of `sst`: one `si` for each shared string. */
  sharedStrings?: string;
  workbookProperties?: string;
}

/** A one-sheet workbook around the given markup, for what the fixtures' producers do not write. */
function workbookOf(markup: Markup): Promise<Blob> {
  return archive({
    // An absolute target, as some producers write.
    '_rels/.rels': rootRelationship('/xl/workbook.xml'),
    'xl/workbook.xml':
      `<workbook xmlns="${MAIN}" xmlns:r="${DOCUMENT_RELS}">${markup.workbookProperties ?? ''}` +
      '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      `<Relationships xmlns="${PACKAGE_RELS}">` +
      `<Relationship Id="rId1" Type="${DOCUMENT_RELS}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${DOCUMENT_RELS}/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId3" Type="${DOCUMENT_RELS}/sharedStrings" Target="sharedStrings.xml"/>` +
      '</Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetData>${markup.rows}</sheetData></worksheet>`,
    // The format in cellStyleXfs is a date format, and is not a cell format.
    'xl/styles.xml':
      `<styleSheet xmlns="${MAIN}">${markup.numberFormats ?? ''}` +
      '<cellStyleXfs count="1"><xf numFmtId="14"/></cellStyleXfs>' +
      `<cellXfs>${markup.cellFormats ?? '<xf numFmtId="0"/>'}</cellXfs></styleSheet>`,
    'xl/sharedStrings.xml': `<sst xmlns="${MAIN}">${markup.sharedStrings ?? ''}</sst>`,
  });
}

async function rowsOf(markup: Markup): Promise<string[][]> {
  const [sheet] = await readSpreadsheet(await workbookOf(markup), 'book.xlsx');
  return sheet.rows;
}

/** A row of number cells, the n-th in cell format n. */
function oneCellPerFormat(row: number, value: number, formats: number): string {
  const cells = Array.from({ length: formats }, (_, format) => `<c s="${format}"><v>${value}</v></c>`);
  return `<row r="${row}">${cells.join('')}</row>`;
}

describe('readSpreadsheet, given a workbook', () => {
  it.each([
    ['openpyxl', 'inline strings, plain and rich; built-in and custom date formats; formulas without a value'],
    ['libreoffice', 'a shared-string table with rich text; the values of formulas; its own number formats'],
    ['prefixed', 'a namespace prefix on every element; cells without references; ISO dates; phonetic guides'],
    ['mac-1904', 'the 1904 date system'],
    ['strict', 'the namespaces of Strict Open XML'],
  ])('reads %s.xlsx as openpyxl does (%s)', async (name) => {
    const sheets = await readSpreadsheet(await fixture(`${name}.xlsx`), `${name}.xlsx`);

    expect(sheets).toEqual(expectedSheets(name));
  });

  it('gives the visible worksheets in workbook order, cells as a person reads them', async () => {
    const [people, dates, last, ...rest] = await readSpreadsheet(await fixture('libreoffice.xlsx'), 'staff.xlsx');

    // The workbook also has a hidden sheet, "Lookup", between the second and the last.
    expect([people.name, dates.name, last.name]).toEqual(['People', 'Dates & times', 'Last']);
    expect(rest).toEqual([]);

    expect(people.rows[1]).toEqual(['Ramesh Kumar', '00123', '45000', 'TRUE', '2019-04-01', '  padded  ']);
    expect(people.rows[3]).toEqual(['李小龍', '', '0.333333333333333', '', '', 'two\nlines']);
    expect(people.rows[4]).toEqual([]);
    expect(people.rows[5]).toEqual(['', '', '', '', '', 'after a blank row']);
    // Formulas: a sum and a division by zero.
    expect(people.rows[6]).toEqual(['Total', '', '45000.6333333333', '', '', '#DIV/0!']);
    expect(people.rows[8]).toEqual(['', 'plain bold and <markup> & more']);
    expect(people.rows[9]).toEqual(['123456789012345', '100000000000000000000', '-17.5', '0.25']);

    const valueByFormat = Object.fromEntries(
      dates.rows.slice(1).map(([format, value]): [string, string] => [format, value]),
    );
    expect(valueByFormat).toEqual({
      'm/d/yy h:mm': '2023-01-15 10:30:00',
      'h:mm:ss': '09:05:07',
      'dd/mm/yyyy': '1999-12-31',
      '[$-409]d\\ mmm\\ yyyy;@': '2030-07-04',
      'yyyy-mm-dd hh:mm:ss': '2001-02-03 23:59:59',
      'd-mmm-yy': '2000-01-01',
      '0.00 "days"': '2.5',
      '#,##0.00_);[Red](#,##0.00)': '1234.5',
      '[h]:mm:ss': '1.5',
      General: '45000',
      // The last three rows hold 1900-01-01, 1900-02-28 and 1900-03-01 under this one format.
      'mm-dd-yy': '1900-03-01',
    });
    expect(dates.rows.slice(-3).map((row) => row[1])).toEqual(['1900-01-01', '1900-02-28', '1900-03-01']);

    expect(last.rows).toEqual([[], [], ['', '', 'alone at C3']]);
  });

  it('goes by the content of the file, not by its name', async () => {
    const sheets = await readSpreadsheet(await fixture('openpyxl.xlsx'), 'employees.csv');

    expect(sheets).toEqual(expectedSheets('openpyxl'));
  });

  it('recognises dates by built-in number format, East Asian ones included, and durations as numbers', async () => {
    const formats = [0, 14, 22, 31, 58, 20, 46, 49, 2];
    const rows = await rowsOf({
      cellFormats: formats.map((id) => `<xf numFmtId="${id}"/>`).join(''),
      rows: oneCellPerFormat(1, 45000.5, formats.length),
    });

    expect(rows).toEqual([
      [
        '45000.5',
        '2023-03-15 12:00:00',
        '2023-03-15 12:00:00',
        '2023-03-15 12:00:00',
        '2023-03-15 12:00:00',
        '2023-03-15 12:00:00',
        '45000.5',
        '45000.5',
        '45000.5',
      ],
    ]);
  });

  it('recognises dates by the letters of a custom number format, outside quotes, escapes and brackets', async () => {
    const codes = [
      'yyyy/mm/dd',
      '[$-F800]dddd\\,\\ mmmm\\ dd\\,\\ yyyy',
      'h:mm AM/PM',
      '[DBNum1][$-804]yyyy&quot;年&quot;m&quot;月&quot;d&quot;日&quot;',
      '0.0 &quot;days&quot;',
      '#,##0\\ \\h\\r\\s',
      '[Red]0.00;[Blue]-0.00',
      '0.00E+00',
      '_-* #,##0.00\\ _d_-;@',
      '[mm]:ss',
      '0;-0;;&quot;yes&quot;',
    ];
    const rows = await rowsOf({
      numberFormats: `<numFmts>${codes.map((code, index) => `<numFmt numFmtId="${200 + index}" formatCode="${code}"/>`).join('')}</numFmts>`,
      cellFormats: codes.map((_, index) => `<xf numFmtId="${200 + index}"/>`).join(''),
      rows: oneCellPerFormat(1, 45000.25, codes.length),
    });

    const date = '2023-03-15 06:00:00';
    expect(rows).toEqual([[date, date, date, date, '45000.25', '45000.25', '45000.25', '45000.25', '45000.25', '45000.25', '45000.25']]);
  });

  it('shows a date serial by Excel\'s calendar, to the nearest second', async () => {
    const serials = [1, 59, 60, 61, 0.75, 45000.99999, 45000.999995, 2958465, 2958466, -1, 0];
    const cells = serials.map((serial) => `<c s="1"><v>${serial}</v></c>`).join('');

    expect(await rowsOf({ cellFormats: '<xf numFmtId="0"/><xf numFmtId="14"/>', rows: `<row>${cells}</row>` })).toEqual([
      [
        '1900-01-01',
        '1900-02-28',
        // Excel counts a 29 February 1900.
        '1900-02-29',
        '1900-03-01',
        '18:00:00',
        '2023-03-15 23:59:59',
        '2023-03-16',
        '9999-12-31',
        '2958466',
        '-1',
        '00:00:00',
      ],
    ]);
  });

  it('counts dates from 1904 in a workbook that says so', async () => {
    const rows = await rowsOf({
      workbookProperties: '<workbookPr date1904="true"/>',
      cellFormats: '<xf numFmtId="0"/><xf numFmtId="14"/>',
      rows: '<row><c s="1"><v>0.5</v></c><c s="1"><v>1</v></c><c s="1"><v>43538.25</v></c><c s="0"><v>43538.25</v></c></row>',
    });

    expect(rows).toEqual([['12:00:00', '1904-01-02', '2023-03-15 06:00:00', '43538.25']]);
  });

  it('reads every kind of cell: shared, inline and formula strings, booleans, errors, numbers', async () => {
    const rows = await rowsOf({
      sharedStrings:
        '<si><t>first</t></si>' +
        '<si><r><rPr><b/></rPr><t xml:space="preserve">rich </t></r><r><t>text</t></r><rPh sb="0" eb="1"><t>guide</t></rPh></si>' +
        '<si/>' +
        '<si><t>return_x000D_&#10;line _x005F_x000D_ kept &amp; &#233;</t></si>',
      rows:
        '<row r="1">' +
        '<c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c>' +
        '<c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>99</v></c><c r="F1" t="s"/>' +
        '</row>' +
        '<row r="2">' +
        '<c r="A2" t="inlineStr"><is><t><![CDATA[<raw> & text]]></t></is></c>' +
        '<c r="B2" t="str"><f>A1&amp;"!"</f><v>first!</v></c>' +
        '<c r="C2" t="b"><v>1</v></c><c r="D2" t="b"><v>0</v></c>' +
        '<c r="E2" t="e"><v>#N/A</v></c>' +
        '<c r="F2"><f>1/3</f><v>0.33333333333333331</v></c>' +
        '<c r="G2" t="n"><v>1.0</v></c><c r="H2"><v>1.2345678901234568E+17</v></c><c r="I2"><f>NOW()</f></c>' +
        '</row>',
    });

    expect(rows).toEqual([
      ['first', 'rich text', '', 'return\r\nline _x000D_ kept & é'],
      ['<raw> & text', 'first!', 'TRUE', 'FALSE', '#N/A', '0.333333333333333', '1', '123456789012346000'],
    ]);
  });

  it('places cells by their references, and after the previous one when they have none', async () => {
    const rows = await rowsOf({
      rows:
        '<row r="3"><c r="C3"><v>1</v></c><c><v>2</v></c><c r="AA3"><v>3</v></c><c r="B3"><v>4</v></c></row>' +
        '<row><c><v>5</v></c></row>' +
        '<row r="2"><c r="b2"><v>6</v></c></row>',
    });

    const third = ['', '4', '1', '2', ...new Array<string>(22).fill(''), '3'];
    expect(rows).toEqual([[], ['', '6'], third, ['5']]);
  });

  it('finds parts whatever the case of their names', async () => {
    const book = await workbookOf({ rows: '<row><c><v>7</v></c></row>' });
    const sheet = await (await openZip(book)).read('xl/worksheets/sheet1.xml');
    const renamed = await (await openZip(book)).rewrite(
      new Map([
        ['xl/worksheets/sheet1.xml', null],
        ['xl/Worksheets/Sheet1.XML', sheet],
      ]),
    );

    expect(await readSpreadsheet(renamed, 'book.xlsx')).toEqual([{ name: 'Sheet1', rows: [['7']] }]);
  });

  it('rejects a password-protected workbook as encrypted', async () => {
    await expect(readSpreadsheet(await fixture('encrypted.xlsx'), 'encrypted.xlsx')).rejects.toMatchObject({
      name: 'SheetError',
      code: 'encrypted',
    });
  });

  it('rejects what is not a workbook it reads as an unsupported format', async () => {
    const wordDocument = await archive({
      '_rels/.rels': rootRelationship('word/document.xml'),
      'word/document.xml':
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>',
    });
    const binaryWorkbook = await archive({
      '_rels/.rels': rootRelationship('xl/workbook.bin'),
      'xl/workbook.bin': '\u0083\u0001\u0000',
    });
    const plainArchive = await archive({ 'notes.txt': 'not a package' });
    const files: [Blob, string][] = [
      [await fixture('legacy.xls'), 'legacy.xls'],
      [wordDocument, 'letter.docx'],
      [binaryWorkbook, 'book.xlsb'],
      [plainArchive, 'archive.zip'],
    ];

    for (const [file, name] of files) {
      await expect(readSpreadsheet(file, name), name).rejects.toMatchObject({
        name: 'SheetError',
        code: 'unsupported-format',
      });
    }
  });

  it('rejects a damaged workbook as corrupt', async () => {
    const whole = await fixture('libreoffice.xlsx');
    const cutShort = whole.slice(0, Math.floor(whole.size / 2));
    const brokenMarkup = await workbookOf({ rows: '<row><c><v>1</v></row>' });
    const outsideTheGrid = await workbookOf({ rows: '<row r="1048577"><c><v>1</v></c></row>' });
    const noSuchColumn = await workbookOf({ rows: '<row r="1"><c r="XFE1"><v>1</v></c></row>' });
    const missingSheet = await (await openZip(await workbookOf({ rows: '' }))).rewrite(
      new Map([['xl/worksheets/sheet1.xml', null]]),
    );
    const files: [Blob, string][] = [
      [cutShort, 'cut short'],
      [brokenMarkup, 'broken markup'],
      [outsideTheGrid, 'row outside the grid'],
      [noSuchColumn, 'column outside the grid'],
      [missingSheet, 'missing sheet part'],
    ];

    for (const [file, what] of files) {
      await expect(readSpreadsheet(file, 'book.xlsx'), what).rejects.toMatchObject({
        name: 'SheetError',
        code: 'corrupt',
      });
    }
  });
});

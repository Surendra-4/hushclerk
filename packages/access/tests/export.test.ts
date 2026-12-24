import { readSpreadsheet } from '@odt/sheets';
import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { exportTables, type ExportProgress } from '../src/index';
import { fixture, open } from './support';

const FILE = 'every-type.accdb';
const BYTE_ORDER_MARK = Uint8Array.of(0xef, 0xbb, 0xbf);

/** The XML of one cell of a worksheet part: its attributes and what is inside it. */
function cell(sheetXml: string, ref: string): { attributes: string; content: string } {
  const found = new RegExp(`<c r="${ref}"([^>]*)>(.*?)</c>`).exec(sheetXml);
  if (found === null) throw new Error(`The sheet has no cell ${ref}`);
  return { attributes: found[1], content: found[2] };
}

async function sheetXml(workbook: Blob, index: number): Promise<string> {
  const archive = await openZip(workbook);
  return new TextDecoder().decode(await archive.read(`xl/worksheets/sheet${index + 1}.xml`));
}

describe('exporting to .xlsx', () => {
  it('writes one sheet per table, in the order asked for, with a header row', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'xlsx', tables: ['Students', 'Fees & Dues 2024-25'] });
    expect(exported.extension).toBe('xlsx');
    expect(exported.truncatedCells).toBe(0);
    expect(exported.unreadableCells).toBe(0);

    const sheets = await readSpreadsheet(exported.blob, 'export.xlsx');
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Students', 'Fees & Dues 2024-25']);
    expect(sheets[0].rows[0]).toEqual([
      'Student ID',
      'Full name',
      'Date of birth',
      'Class',
      'Fees paid',
      'Boarder',
      'Remarks',
      'Fees doubled',
      'Label',
    ]);
    expect(sheets[0].rows[1]).toEqual([
      '1',
      'Aarav Sharma',
      '2011-04-17',
      '8',
      '12500.5',
      'TRUE',
      'Scholarship holder',
      '25001',
      'Aarav Sharma / class 8',
    ]);
    expect(sheets[1].rows).toEqual([
      ['Amount (₹)', '学生姓名', 'Имя ученика', 'E-mail address', '% paid', 'Has, comma'],
      ['1500', '李雷', 'Анна', 'anna@example.com', '100', 'a, b'],
      ['0.5', '韩梅梅', 'Борис', '', '12.5', 'say "hi"'],
    ]);
  });

  it('exports every table when none is named', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'xlsx' });
    const sheets = await readSpreadsheet(exported.blob, 'export.xlsx');
    expect(sheets.map((sheet) => [sheet.name, sheet.rows.length - 1])).toEqual([
      ['Attendance', 1485],
      ['Empty table', 0],
      ['Every type', 7],
      ['Fees & Dues 2024-25', 2],
      ['Students', 5],
    ]);
  });

  it('writes numbers, dates and yes/no as such, and text as text', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'xlsx', tables: ['Students'] });
    const xml = await sheetXml(exported.blob, 0);

    const number = cell(xml, 'E2');
    expect(number.attributes).not.toContain('t=');
    expect(number.content).toBe('<v>12500.5</v>');
    expect(cell(xml, 'B2').attributes).toContain('t="inlineStr"');
    expect(cell(xml, 'F2').attributes).toContain('t="b"');
    // 2011-04-17 is day 40650 of the spreadsheet calendar; a date is that number with a date format.
    const date = cell(xml, 'C2');
    expect(date.content).toBe('<v>40650</v>');
    expect(date.attributes).toMatch(/s="\d+"/);
    // A Null leaves its cell out.
    expect(xml).not.toContain('<c r="C5"');
  });

  it('keeps exact digits as text, and a time without a date readable', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'xlsx', tables: ['Every type'] });
    const [sheet] = await readSpreadsheet(exported.blob, 'export.xlsx');
    const column = (name: string): number => sheet.rows[0].indexOf(name);
    const row = (key: string): string[] => sheet.rows.find((candidate) => candidate[0] === key) ?? [];

    expect(row('typical')[column('Currency')]).toBe('19.99');
    expect(row('typical')[column('Date/Time')]).toBe('2024-03-15 13:45:30');
    expect(row('typical')[column('Single')]).toBe('0.1');
    expect(row('extremes')[column('Currency')]).toBe('922337203685477.5807');
    expect(row('extremes')[column('Decimal')]).toBe('1234567890123456789012.123456');
    expect(row('extremes')[column('Large number')]).toBe('9007199254740993');
    expect(row('time only')[column('Date/Time')]).toBe('08:30:00');
    expect(row('date only')[column('Date/Time')]).toBe('2024-03-15');
    expect(row('negative')[column('Date/Time')]).toBe('1850-05-01 06:00:00');
    expect(row('typical')[column('OLE object')]).toBe('[OLE object, 2.9 KB]');
  });

  it('counts the cells whose text was cut at the limit of a spreadsheet cell', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'xlsx', tables: ['Every type'] });
    expect(exported.truncatedCells).toBe(1);
    const [sheet] = await readSpreadsheet(exported.blob, 'export.xlsx');
    const long = sheet.rows.find((row) => row[0] === 'extremes')?.[sheet.rows[0].indexOf('Long text')];
    expect(long).toHaveLength(32_767);
  });
});

describe('exporting to CSV', () => {
  it('writes one table as a .csv file', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'csv', tables: ['Students'] });
    expect(exported.extension).toBe('csv');
    // Excel needs the byte-order mark to read the file as UTF-8. Blob.text() drops it.
    expect(new Uint8Array(await exported.blob.slice(0, 3).arrayBuffer())).toEqual(BYTE_ORDER_MARK);
    expect(await exported.blob.text()).toBe(
      [
        'Student ID,Full name,Date of birth,Class,Fees paid,Boarder,Remarks,Fees doubled,Label',
        '1,Aarav Sharma,2011-04-17,8,12500.5,TRUE,Scholarship holder,25001,Aarav Sharma / class 8',
        '2,王小明,2010-11-02,9,0,FALSE,,0,王小明 / class 9',
        "3,Zoë Müller-O'Brien,2012-01-30,7,9999.9999,TRUE,,19999.9998,Zoë Müller-O'Brien / class 7",
        '4,ليلى حسن,,,,FALSE,"Joined mid-term\r\nSecond line",,ليلى حسن / class ',
        '5,Émile 😀,2011-12-25,8,-45.25,FALSE,emoji in the name,-90.5,Émile 😀 / class 8',
        '',
      ].join('\r\n'),
    );
  });

  it('uses the separator asked for', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'csv', tables: ['Fees & Dues 2024-25'], delimiter: ';' });
    const lines = (await exported.blob.text()).split('\r\n');
    expect(lines[1]).toBe('1500;李雷;Анна;anna@example.com;100;a, b');
    expect(lines[2]).toBe('0.5;韩梅梅;Борис;;12.5;"say ""hi"""');
  });

  it('keeps long text whole and exact digits exact', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'csv', tables: ['Every type'] });
    expect(exported.truncatedCells).toBe(0);
    const text = await exported.blob.text();
    expect(text).toContain('Long text. '.repeat(3000));
    expect(text).toContain(',1234567890123456789012.123456,922337203685477.5807,TRUE,9999-12-31 23:59:59,');
    expect(text).toContain(',08:30:00,');
  });

  it('writes several tables as a .zip of .csv files named after them', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'csv' });
    expect(exported.extension).toBe('zip');
    const archive = await openZip(exported.blob);
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      'Attendance.csv',
      'Empty table.csv',
      'Every type.csv',
      'Fees & Dues 2024-25.csv',
      'Students.csv',
    ]);
    const fees = new TextDecoder().decode(await archive.read('Fees & Dues 2024-25.csv'));
    expect(fees.split('\r\n')[1]).toBe('1500,李雷,Анна,anna@example.com,100,"a, b"');
    const attendance = new TextDecoder().decode(await archive.read('Attendance.csv'));
    expect(attendance.split('\r\n')).toHaveLength(1485 + 2);
  });
});

describe('exporting only the first rows', () => {
  it('writes at most the row limit of each table, and says so in its progress', async () => {
    const info = await open(await fixture(FILE));
    const events: ExportProgress[] = [];
    const exported = await exportTables(info.id, { format: 'xlsx', rowLimit: 3 }, (progress) => {
      events.push(progress);
    });
    const sheets = await readSpreadsheet(exported.blob, 'export.xlsx');
    expect(sheets.map((sheet) => [sheet.name, sheet.rows.length - 1])).toEqual([
      ['Attendance', 3],
      ['Empty table', 0],
      ['Every type', 3],
      ['Fees & Dues 2024-25', 2],
      ['Students', 3],
    ]);
    expect(sheets[4].rows[3][1]).toBe("Zoë Müller-O'Brien");
    expect(events.filter((event) => event.table === 'Attendance').at(-1)).toMatchObject({ rows: 3, totalRows: 3 });
  });

  it('applies the limit to each file of a CSV export, and rejects a limit that is not a count', async () => {
    const info = await open(await fixture(FILE));
    const exported = await exportTables(info.id, { format: 'csv', tables: ['Attendance', 'Students'], rowLimit: 2 });
    const archive = await openZip(exported.blob);
    const attendance = new TextDecoder().decode(await archive.read('Attendance.csv'));
    expect(attendance.trimEnd().split('\r\n')).toHaveLength(3);
    await expect(exportTables(info.id, { format: 'csv', rowLimit: -1 })).rejects.toBeInstanceOf(RangeError);
    await expect(exportTables(info.id, { format: 'csv', rowLimit: Number.NaN })).rejects.toBeInstanceOf(RangeError);
  });
});

describe('export progress', () => {
  it('reports each table from its first row to its last', async () => {
    const info = await open(await fixture(FILE));
    const events: ExportProgress[] = [];
    await exportTables(info.id, { format: 'xlsx', tables: ['Attendance', 'Students'] }, (progress) => events.push(progress));

    expect(events[0]).toEqual({ table: 'Attendance', tableIndex: 0, tableCount: 2, rows: 0, totalRows: 1485 });
    expect(events.at(-1)).toEqual({ table: 'Students', tableIndex: 1, tableCount: 2, rows: 5, totalRows: 5 });
    const attendance = events.filter((event) => event.table === 'Attendance').map((event) => event.rows);
    expect(attendance.at(-1)).toBe(1485);
    expect(attendance).toEqual([...attendance].sort((a, b) => a - b));
    expect(events.findIndex((event) => event.table === 'Students')).toBe(attendance.length);
  });
});

describe('holding and stopping an export from its progress callback', () => {
  it('waits for a promise the callback returns before reading on', async () => {
    const info = await open(await fixture(FILE));
    const order: string[] = [];
    await exportTables(info.id, { format: 'csv', tables: ['Students'] }, async (progress) => {
      order.push(`called ${progress.rows}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(`let go ${progress.rows}`);
    });
    expect(order).toEqual(['called 0', 'let go 0', 'called 5', 'let go 5']);
  });

  it('stops with the error the callback throws or rejects with, and the database stays usable', async () => {
    const info = await open(await fixture(FILE));
    const stopAfter = (rows: number) => (progress: ExportProgress) => {
      if (progress.rows >= rows) throw new Error('cancelled by the visitor');
    };
    await expect(exportTables(info.id, { format: 'xlsx' }, stopAfter(0))).rejects.toThrow('cancelled by the visitor');
    await expect(
      exportTables(info.id, { format: 'csv', tables: ['Attendance'] }, async (progress) => stopAfter(1000)(progress)),
    ).rejects.toThrow('cancelled by the visitor');
    const exported = await exportTables(info.id, { format: 'csv', tables: ['Students'] });
    expect(await exported.blob.text()).toContain('5,Émile 😀,2011-12-25,');
  });
});

describe('export requests that cannot be met', () => {
  it('rejects a table that does not exist, and an empty list of tables', async () => {
    const info = await open(await fixture(FILE));
    await expect(exportTables(info.id, { format: 'xlsx', tables: ['Nope'] })).rejects.toBeInstanceOf(RangeError);
    await expect(exportTables(info.id, { format: 'csv', tables: [] })).rejects.toBeInstanceOf(RangeError);
    await expect(exportTables(info.id + 1000, { format: 'csv' })).rejects.toBeInstanceOf(RangeError);
  });
});

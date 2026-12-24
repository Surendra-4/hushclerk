import { describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, readRows, type AccessCell } from '../src/index';
import { allRows, fixture, open, rowByKey } from './support';

/**
 * tests/fixtures/every-type.accdb is written by scripts/MakeFixtures.java, which lists every
 * value asserted here.
 */
const FILE = 'every-type.accdb';

const utc = (iso: string): Date => new Date(`${iso}Z`);

describe('opening an .accdb', () => {
  it('names the format and lists the user tables by name, with their row counts', async () => {
    const info = await open(await fixture(FILE));
    expect(info.format).toBe('Access 2019 or later (.accdb)');
    expect(info.tables.map((table) => [table.name, table.rowCount])).toEqual([
      ['Attendance', 1485],
      ['Empty table', 0],
      ['Every type', 7],
      ['Fees & Dues 2024-25', 2],
      ['Students', 5],
    ]);
    expect(info.unreadableTables).toEqual([]);
    expect(info.incompleteTables).toEqual([]);
    expect(info).not.toHaveProperty('codePage');
  });

  it('leaves out the tables Access hides and reports linked tables apart', async () => {
    const info = await open(await fixture(FILE));
    const names = info.tables.map((table) => table.name);
    expect(names).not.toContain('USysSettings');
    expect(names.some((name) => name.startsWith('MSys'))).toBe(false);
    expect(info.linkedTables).toEqual([{ name: 'Remote orders', source: 'C:\\Data\\backend.accdb' }]);
  });

  it('describes every column type in words', async () => {
    const info = await open(await fixture(FILE));
    const columns = info.tables.find((table) => table.name === 'Every type')?.columns;
    expect(columns).toEqual([
      { name: 'Key', type: 'text', typeLabel: 'Short text', size: 20 },
      { name: 'Short text', type: 'text', typeLabel: 'Short text', size: 40 },
      { name: 'Long text', type: 'long-text', typeLabel: 'Long text' },
      { name: 'Rich text', type: 'long-text', typeLabel: 'Long text (rich text)' },
      { name: 'Web link', type: 'hyperlink', typeLabel: 'Hyperlink' },
      { name: 'Byte', type: 'byte', typeLabel: 'Number (byte)' },
      { name: 'Integer', type: 'integer', typeLabel: 'Number (integer)' },
      { name: 'Long integer', type: 'long-integer', typeLabel: 'Number (long integer)' },
      { name: 'Single', type: 'single', typeLabel: 'Number (single)' },
      { name: 'Double', type: 'double', typeLabel: 'Number (double)' },
      { name: 'Decimal', type: 'decimal', typeLabel: 'Number (decimal 28,6)' },
      { name: 'Currency', type: 'currency', typeLabel: 'Currency' },
      { name: 'Yes/No', type: 'yes-no', typeLabel: 'Yes/No' },
      { name: 'Date/Time', type: 'date-time', typeLabel: 'Date/Time' },
      { name: 'Replication ID', type: 'guid', typeLabel: 'Replication ID' },
      { name: 'Large number', type: 'big-integer', typeLabel: 'Large number' },
      { name: 'Date/Time extended', type: 'date-time-extended', typeLabel: 'Date/Time extended' },
      { name: 'OLE object', type: 'ole-object', typeLabel: 'OLE object' },
      { name: 'Binary', type: 'binary', typeLabel: 'Binary' },
      { name: 'Auto', type: 'auto-number', typeLabel: 'AutoNumber' },
    ]);
  });

  it('marks calculated columns and gives them the type of their result', async () => {
    const info = await open(await fixture(FILE));
    const columns = info.tables.find((table) => table.name === 'Students')?.columns.slice(-2);
    expect(columns).toEqual([
      { name: 'Fees doubled', type: 'double', typeLabel: 'Number (double), calculated' },
      { name: 'Label', type: 'text', typeLabel: 'Short text, calculated' },
    ]);
  });
});

describe('cell values', () => {
  it('reads each type as a spreadsheet can use it', async () => {
    const info = await open(await fixture(FILE));
    expect(rowByKey(info, 'Every type', 'typical')).toEqual({
      Key: 'typical',
      'Short text': 'Hello, world',
      'Long text': 'A memo of modest length.',
      'Rich text': 'Bold & italic\nSecond line <ok>',
      'Web link': 'Example site (https://example.com/path#section)',
      Byte: 200,
      Integer: -12345,
      'Long integer': 2_000_000_000,
      Single: 0.1,
      Double: 1234.5678,
      Decimal: 1234.5,
      Currency: 19.99,
      'Yes/No': true,
      'Date/Time': utc('2024-03-15T13:45:30'),
      'Replication ID': '{6B29FC40-CA47-1067-B31D-00DD010662DA}',
      'Large number': 42,
      'Date/Time extended': '2024-03-15 13:45:30.1234567',
      'OLE object': '[OLE object, 2.9 KB]',
      Binary: '[Binary data, 16 bytes]',
      Auto: 1,
    });
  });

  it('keeps Null apart from an empty text and from zero', async () => {
    const info = await open(await fixture(FILE));
    const nulls = rowByKey(info, 'Every type', 'nulls');
    for (const [name, value] of Object.entries(nulls)) {
      if (name === 'Key' || name === 'Auto') continue;
      // A yes/no field has no Null: it is false.
      expect(value, name).toBe(name === 'Yes/No' ? false : null);
    }

    expect(rowByKey(info, 'Every type', 'zeros')).toEqual({
      Key: 'zeros',
      'Short text': '',
      'Long text': '',
      'Rich text': '',
      'Web link': 'http://zero.example',
      Byte: 0,
      Integer: 0,
      'Long integer': 0,
      Single: 0,
      Double: 0,
      Decimal: 0,
      Currency: 0,
      'Yes/No': false,
      'Date/Time': '00:00:00',
      'Replication ID': '{00000000-0000-0000-0000-000000000000}',
      'Large number': 0,
      'Date/Time extended': '0001-01-01 00:00:00.0000000',
      'OLE object': '',
      Binary: '',
      Auto: 3,
    });
  });

  it('gives exact digits as text where a number would round them', async () => {
    const info = await open(await fixture(FILE));
    const extremes = rowByKey(info, 'Every type', 'extremes');
    expect(extremes).toMatchObject({
      Byte: 255,
      Integer: -32768,
      'Long integer': -2_147_483_648,
      Single: 3.4028235e38,
      Double: 1.7976931348623157e308,
      Decimal: '1234567890123456789012.123456',
      Currency: '922337203685477.5807',
      'Large number': '9007199254740993',
      'Date/Time': utc('9999-12-31T23:59:59'),
      'Date/Time extended': '9999-12-31 23:59:59.9999999',
      'Replication ID': '{FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF}',
      'OLE object': '[OLE object, 8.8 KB]',
    });
    expect(extremes['Short text']).toBe('0123456789'.repeat(4));
  });

  it('reads negative numbers, and a date before 1899-12-30 with its time of day', async () => {
    const info = await open(await fixture(FILE));
    expect(rowByKey(info, 'Every type', 'negative')).toMatchObject({
      'Short text': 'café',
      Byte: 1,
      Integer: -1,
      'Long integer': -1,
      Single: -0.1,
      Double: -1e-7,
      Decimal: -0.000001,
      Currency: -0.0001,
      'Large number': '-9223372036854775808',
      'Date/Time': utc('1850-05-01T06:00:00'),
      'Date/Time extended': '1850-05-01 06:00:00.0000000',
      'OLE object': '[OLE object, 1 byte]',
      Binary: '[Binary data, 3 bytes]',
    });
  });

  it('shows a time without a date as a time, and a date without a time as midnight UTC', async () => {
    const info = await open(await fixture(FILE));
    expect(rowByKey(info, 'Every type', 'time only')['Date/Time']).toBe('08:30:00');
    expect(rowByKey(info, 'Every type', 'date only')['Date/Time']).toEqual(utc('2024-03-15T00:00:00'));
  });

  it('reads long text stored on one other page and across several', async () => {
    const info = await open(await fixture(FILE));
    const long = rowByKey(info, 'Every type', 'extremes')['Long text'];
    expect(long).toBe('Long text. '.repeat(3000));
    const devanagari = rowByKey(info, 'Every type', 'negative')['Long text'];
    expect(devanagari).toBe('नमस्ते '.repeat(500).slice(0, 3000));
  });

  it('turns rich text into plain lines and a hyperlink into its address', async () => {
    const info = await open(await fixture(FILE));
    const extremes = rowByKey(info, 'Every type', 'extremes');
    expect(extremes['Rich text']).toBe('one\n• first\n• second');
    expect(extremes['Web link']).toBe('https://plain.example/');
  });

  it('reads text in any script, and the results of calculated columns', async () => {
    const info = await open(await fixture(FILE));
    expect(allRows(info, 'Students')).toEqual([
      [1, 'Aarav Sharma', utc('2011-04-17T00:00:00'), 8, 12500.5, true, 'Scholarship holder', 25001, 'Aarav Sharma / class 8'],
      [2, '王小明', utc('2010-11-02T00:00:00'), 9, 0, false, null, 0, '王小明 / class 9'],
      [3, "Zoë Müller-O'Brien", utc('2012-01-30T00:00:00'), 7, 9999.9999, true, '', 19999.9998, "Zoë Müller-O'Brien / class 7"],
      [4, 'ليلى حسن', null, null, null, false, 'Joined mid-term\r\nSecond line', null, 'ليلى حسن / class '],
      [5, 'Émile 😀', utc('2011-12-25T00:00:00'), 8, -45.25, false, 'emoji in the name', -90.5, 'Émile 😀 / class 8'],
    ]);
  });

  it('reads table and column names with punctuation and other scripts', async () => {
    const info = await open(await fixture(FILE));
    const table = info.tables.find((candidate) => candidate.name === 'Fees & Dues 2024-25');
    expect(table?.columns.map((column) => column.name)).toEqual([
      'Amount (₹)',
      '学生姓名',
      'Имя ученика',
      'E-mail address',
      '% paid',
      'Has, comma',
    ]);
    expect(allRows(info, 'Fees & Dues 2024-25')).toEqual([
      [1500, '李雷', 'Анна', 'anna@example.com', 100, 'a, b'],
      [0.5, '韩梅梅', 'Борис', null, 12.5, 'say "hi"'],
    ]);
  });
});

describe('paging through a table', () => {
  /** The fixture wrote rows 1 to 1500, deleted every 97th, and rewrote every 251st with a long note. */
  const expected: AccessCell[][] = [];
  for (let id = 1; id <= 1500; id++) {
    if (id % 97 === 0) continue;
    const day = new Date(Date.UTC(2024, 0, 1 + ((id - 1) % 366)));
    const note = id % 251 === 0 ? `moved ${'x'.repeat(200)}` : id % 10 === 0 ? null : `note ${id}`;
    expected.push([id, day, (id * 7) % 500, id % 3 !== 0, note]);
  }

  it('skips deleted rows and keeps a moved row where it was', async () => {
    const info = await open(await fixture(FILE));
    expect(allRows(info, 'Attendance')).toEqual(expected);
  });

  it('returns the same rows for any offset and limit as reading the whole table', async () => {
    const info = await open(await fixture(FILE));
    const stretches = [
      [0, 1],
      [0, 200],
      [1, 199],
      [250, 3],
      [777, 500],
      [1484, 1],
      [1484, 50],
      [1400, 1000],
    ];
    for (const [offset, limit] of stretches) {
      expect(readRows(info.id, 'Attendance', offset, limit), `${offset}+${limit}`).toEqual(
        expected.slice(offset, offset + limit),
      );
    }
  });

  it('returns nothing past the end, for no rows asked, and for an empty table', async () => {
    const info = await open(await fixture(FILE));
    expect(readRows(info.id, 'Attendance', 1485, 10)).toEqual([]);
    expect(readRows(info.id, 'Attendance', 5000, 10)).toEqual([]);
    expect(readRows(info.id, 'Attendance', 0, 0)).toEqual([]);
    expect(readRows(info.id, 'Attendance', -1, 10)).toEqual([]);
    expect(readRows(info.id, 'Empty table', 0, 10)).toEqual([]);
  });
});

describe('ids and names that are not open', () => {
  it('throws a RangeError for an unknown table or database', async () => {
    const info = await open(await fixture(FILE));
    expect(() => readRows(info.id, 'No such table', 0, 1)).toThrow(RangeError);
    expect(() => readRows(info.id, 'students', 0, 1)).toThrow(RangeError);
    expect(() => readRows(info.id + 1000, 'Students', 0, 1)).toThrow(RangeError);
  });

  it('forgets a database once it is closed, and keeps others open', async () => {
    const first = await openDatabase(await fixture(FILE));
    const second = await open(await fixture(FILE));
    expect(first.id).not.toBe(second.id);
    closeDatabase(first.id);
    closeDatabase(first.id);
    expect(() => readRows(first.id, 'Students', 0, 1)).toThrow(RangeError);
    expect(readRows(second.id, 'Students', 0, 1)).toHaveLength(1);
  });
});

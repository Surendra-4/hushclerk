import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { readSpreadsheet, writeXlsx, type CellValue, type SheetInput } from '../src/index';

function utc(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second));
}

/** A one-column sheet holding `values`, written and read back: the values as they come out. */
async function roundTrip(values: CellValue[]): Promise<string[]> {
  const workbook = await writeXlsx([{ name: 'Sheet', columns: [{ header: 'h' }], rows: values.map((value) => [value]) }]);
  const [sheet] = await readSpreadsheet(workbook, 'sheet.xlsx');
  return values.map((_, index) => sheet.rows[index + 1]?.[0] ?? '');
}

async function sheetNames(inputs: SheetInput[]): Promise<string[]> {
  const sheets = await readSpreadsheet(await writeXlsx(inputs), 'names.xlsx');
  return sheets.map((sheet) => sheet.name);
}

function named(name: string): SheetInput {
  return { name, columns: [{ header: 'h' }], rows: [] };
}

describe('writeXlsx', () => {
  it('writes a workbook whose values read back as a person would read them', async () => {
    const workbook = await writeXlsx([
      {
        name: 'Staff',
        columns: [
          { header: 'ID', type: 'text' },
          { header: 'Name' },
          { header: 'Salary' },
          { header: 'Active' },
          { header: 'Joined' },
          { header: 'Last seen' },
        ],
        rows: [
          ['00123', 'Ramesh Kumar', 45000.5, true, utc(2019, 4, 1), utc(2026, 11, 30, 18, 5, 9)],
          [124, 'Zoë Åström', -0.1 - 0.2, false, utc(2024, 2, 29), utc(2000, 1, 1)],
        ],
      },
      { name: 'Empty', columns: [{ header: 'Only a header' }], rows: [] },
    ]);

    expect(workbook.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(await readSpreadsheet(workbook, 'staff.xlsx')).toEqual([
      {
        name: 'Staff',
        rows: [
          ['ID', 'Name', 'Salary', 'Active', 'Joined', 'Last seen'],
          ['00123', 'Ramesh Kumar', '45000.5', 'TRUE', '2019-04-01', '2026-11-30 18:05:09'],
          ['124', 'Zoë Åström', '-0.3', 'FALSE', '2024-02-29', '2000-01-01'],
        ],
      },
      { name: 'Empty', rows: [['Only a header']] },
    ]);
  });

  it('leaves a cell blank for a missing value, and later cells in their columns', async () => {
    const workbook = await writeXlsx([
      {
        name: 'Gaps',
        columns: [{ header: 'a' }, { header: '' }, { header: 'c' }],
        rows: [
          [null, undefined, 'c2'],
          [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
          ['', new Date(Number.NaN), 0],
          [],
          ['a5'],
        ],
      },
    ]);

    const [sheet] = await readSpreadsheet(workbook, 'gaps.xlsx');
    expect(sheet.rows).toEqual([['a', '', 'c'], ['', '', 'c2'], [], ['', '', '0'], [], ['a5']]);
  });

  it('writes rows shorter and longer than the header as they are', async () => {
    const workbook = await writeXlsx([
      { name: 'Ragged', columns: [{ header: 'a' }, { header: 'b' }], rows: [['a2'], ['a3', 'b3', 'c3', 4]] },
    ]);

    const [sheet] = await readSpreadsheet(workbook, 'ragged.xlsx');
    expect(sheet.rows).toEqual([['a', 'b'], ['a2'], ['a3', 'b3', 'c3', '4']]);
  });

  it('keeps white space, tabs and line breaks, with every line end as a line feed', async () => {
    const texts = ['  two leading', 'two trailing  ', ' ', '\ttab\tinside\t', 'one\ntwo\n', 'dos\r\nmac\rend\r'];
    expect(await roundTrip(texts)).toEqual([
      '  two leading',
      'two trailing  ',
      ' ',
      '\ttab\tinside\t',
      'one\ntwo\n',
      'dos\nmac\nend\n',
    ]);
  });

  it('drops the characters XML cannot carry and nothing else', async () => {
    const texts = [
      'a\u0000b\u0008c\u000bd\u000ce\u001ff\ufffeg\uffffh',
      'lone \ud83d high, lone \ude00 low',
      'pair 😀 kept',
      '<tag attr="1"> & </tag> ]]> \'',
      '\u0001',
    ];
    expect(await roundTrip(texts)).toEqual([
      'abcdefgh',
      'lone  high, lone  low',
      'pair 😀 kept',
      '<tag attr="1"> & </tag> ]]> \'',
      '',
    ]);
  });

  it('cuts text at the 32,767 characters a cell can hold, never through a surrogate pair', async () => {
    const [plain, astral, exact] = await roundTrip([
      'a'.repeat(40_000),
      `${'a'.repeat(32_766)}😀b`,
      'b'.repeat(32_767),
    ]);
    expect(plain).toBe('a'.repeat(32_767));
    expect(astral).toBe('a'.repeat(32_766));
    expect(exact).toBe('b'.repeat(32_767));
  });

  it('keeps text that looks like an _xHHHH_ escape as text', async () => {
    const texts = ['_x000D_', '_x005F_', '_x005F_x000D_', '_x0041_x0042_', 'part_x00e9_name', '_x12_ _xZZZZ_ _X0041_'];
    expect(await roundTrip(texts)).toEqual(texts);
  });

  it('writes a date Excel has no serial number for as text', async () => {
    const dates = [utc(1899, 12, 31), utc(1850, 6, 15, 8, 30), new Date(Date.UTC(10_000, 0, 1)), utc(1900, 1, 1)];
    expect(await roundTrip(dates)).toEqual(['1899-12-31', '1850-06-15 08:30:00', '+010000-01-01', '1900-01-01']);
  });

  it('reads rows from generators and async iterables, one sheet after the other', async () => {
    const pulled: string[] = [];
    function* countTo(limit: number): Generator<CellValue[]> {
      for (let n = 1; n <= limit; n++) {
        pulled.push(`sync ${n}`);
        yield [n];
      }
    }
    async function* countToSlowly(limit: number): AsyncGenerator<CellValue[]> {
      for (let n = 1; n <= limit; n++) {
        await new Promise((resolve) => setTimeout(resolve, 1));
        pulled.push(`async ${n}`);
        yield [n * 10];
      }
    }

    const workbook = await writeXlsx([
      { name: 'Async', columns: [{ header: 'n' }], rows: countToSlowly(3) },
      { name: 'Sync', columns: [{ header: 'n' }], rows: countTo(2) },
    ]);

    expect(pulled).toEqual(['async 1', 'async 2', 'async 3', 'sync 1', 'sync 2']);
    expect(await readSpreadsheet(workbook, 'streams.xlsx')).toEqual([
      { name: 'Async', rows: [['n'], ['10'], ['20'], ['30']] },
      { name: 'Sync', rows: [['n'], ['1'], ['2']] },
    ]);
  });

  it('makes sheet names legal', async () => {
    expect(
      await sheetNames([
        named('Q1/Q2: [draft]*?\\'),
        named('A name that is far longer than thirty-one characters'),
        named("'quoted'"),
        named('  padded\t'),
        named('History'),
        named(''),
        named(`${'x'.repeat(30)}😀`),
      ]),
    ).toEqual([
      'Q1_Q2_ _draft____',
      'A name that is far longer than',
      'quoted',
      'padded',
      'History_',
      'Sheet',
      'x'.repeat(30),
    ]);
  });

  it('makes sheet names unique without regard to case', async () => {
    const long = 'y'.repeat(31);
    expect(
      await sheetNames([named('Data'), named('DATA'), named('Data (2)'), named('data'), named(long), named(long), named(''), named('?')]),
    ).toEqual(['Data', 'DATA (2)', 'Data (2) (2)', 'data (3)', long, `${'y'.repeat(27)} (2)`, 'Sheet', '_']);
  });

  it(
    'continues a sheet with more rows than Excel holds on a following sheet, under the same header',
    async () => {
      const rowsThatFit = 1_048_575;
      function* numbers(): Generator<CellValue[]> {
        for (let n = 1; n <= rowsThatFit + 2; n++) yield [n];
      }

      const workbook = await writeXlsx([
        { name: 'Big', columns: [{ header: 'n' }], rows: numbers() },
        { name: 'Big (2)', columns: [{ header: 'taken' }], rows: [] },
      ]);

      const [first, second, third] = await readSpreadsheet(workbook, 'big.xlsx');
      expect([first.name, second.name, third.name]).toEqual(['Big', 'Big (3)', 'Big (2)']);
      expect(first.rows).toHaveLength(rowsThatFit + 1);
      expect(first.rows.slice(0, 2)).toEqual([['n'], ['1']]);
      expect(first.rows.at(-1)).toEqual([String(rowsThatFit)]);
      expect(second.rows).toEqual([['n'], [String(rowsThatFit + 1)], [String(rowsThatFit + 2)]]);
      expect(third.rows).toEqual([['taken']]);
    },
    300_000,
  );

  it('starts the package with the parts that programs sniffing file types look for', async () => {
    const workbook = await writeXlsx([named('One'), named('Two')]);

    const archive = await openZip(workbook);
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
  });

  it('holds as many columns as Excel has and rejects more', async () => {
    const widest = Array.from({ length: 16_384 }, (_, index) => ({ header: `c${index + 1}` }));
    const [sheet] = await readSpreadsheet(await writeXlsx([{ name: 'Wide', columns: widest, rows: [] }]), 'wide.xlsx');
    expect(sheet.rows[0]).toHaveLength(16_384);
    expect(sheet.rows[0].at(-1)).toBe('c16384');

    const tooWide = [...widest, { header: 'one too many' }];
    await expect(writeXlsx([{ name: 'Wide', columns: tooWide, rows: [] }])).rejects.toMatchObject({
      name: 'SheetError',
      code: 'too-many-columns',
    });
    const longRow = new Array<CellValue>(16_385).fill(1);
    await expect(writeXlsx([{ name: 'Wide', columns: [{ header: 'h' }], rows: [longRow] }])).rejects.toMatchObject({
      name: 'SheetError',
      code: 'too-many-columns',
    });
  });

  it('rejects a workbook without sheets', async () => {
    await expect(writeXlsx([])).rejects.toMatchObject({ name: 'SheetError', code: 'no-sheets' });
  });

  it('fails with the error a row source throws', async () => {
    function* broken(): Generator<CellValue[]> {
      yield [1];
      throw new RangeError('the table ended early');
    }
    await expect(writeXlsx([{ name: 'Broken', columns: [{ header: 'n' }], rows: broken() }])).rejects.toThrow(
      'the table ended early',
    );
  });
});

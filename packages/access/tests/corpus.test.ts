import { openAsBlob } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type OpenProgress } from '../src/index';
import { allRows, corpusPath, hasCorpus, open } from './support';

/**
 * Tests on databases written by Access itself, which no committed fixture is. They need the
 * samples that scripts/fetch-corpus.sh downloads and are skipped without them. The rows expected
 * of the encrypted and calculated-field samples are the ones the Jackcess test suites assert.
 */
const jackcess = (path: string): string => corpusPath(`jackcess/src/test/data/${path}`);
const encrypted = (name: string): string => corpusPath(`jackcess-encrypt/src/test/data/${name}`);
const ucanaccess = (name: string): string => corpusPath(`ucanaccess/src/test/resources/testdbs/${name}`);

describe.skipIf(!hasCorpus)('databases written by Access', () => {
  describe('encrypted .accdb files', () => {
    it.each([
      ['Access 2007 (RC4)', 'db2007-oldenc.accdb', 'Test123', 'Table1', [[1, 'foo']]],
      ['agile with SHA-1', 'db2007-enc.accdb', 'Test123', 'Table1', [[1, 'foo']]],
      [
        'agile with SHA-512',
        'db2013-enc.accdb',
        '1234',
        'Customers',
        [
          [1, 'Test'],
          [2, 'Test2'],
          [3, 'a'],
          [4, null],
          [5, 'c'],
          [6, 'd'],
          [7, 'f'],
        ],
      ],
      ['AES without password stretching', 'db-nonstandard.accdb', 'password', 'Table_One', [[1, 'test']]],
    ])('opens one encrypted with %s, given its password', async (_, file, password, table, rows) => {
      const info = await open(encrypted(file), { password });
      expect(info.tables.map((candidate) => candidate.name)).toEqual([table]);
      expect(allRows(info, table)).toEqual(rows);
    });

    it.each(['db2007-oldenc.accdb', 'db2007-enc.accdb', 'db2013-enc.accdb', 'db-nonstandard.accdb'])(
      'asks for the password of %s and rejects a wrong one',
      async (file) => {
        await expect(openDatabase(await openAsBlob(encrypted(file)))).rejects.toMatchObject({ code: 'password-required' });
        await expect(openDatabase(await openAsBlob(encrypted(file)), { password: 'WrongPassword' })).rejects.toMatchObject({
          code: 'wrong-password',
        });
      },
    );

    it('reports progress while decrypting', async () => {
      const file = await openAsBlob(encrypted('db2013-enc.accdb'));
      const phases: OpenProgress[] = [];
      const info = await openDatabase(file, { password: '1234' }, (progress) => phases.push(progress));
      closeDatabase(info.id);
      const decrypting = phases.filter((progress) => progress.phase === 'decrypting');
      expect(decrypting.length).toBeGreaterThan(0);
      expect(decrypting.at(-1)).toEqual({ phase: 'decrypting', done: file.size, total: file.size });
    });
  });

  describe('encoded .mdb files, which need no password', () => {
    it.each([
      ['Access 2000', 'db-enc.mdb', 'Access 2000–2003 (.mdb)'],
      ['Access 97', 'db97-enc.mdb', 'Access 97 (.mdb)'],
    ])('decodes an %s file', async (_, file, format) => {
      const info = await open(encrypted(file));
      expect(info.format).toBe(format);
      expect(allRows(info, 'Table1')).toEqual([
        [1, 'hello', 0],
        [2, 'world', 42],
      ]);
    });
  });

  describe('file formats', () => {
    it.each([
      ['V1997/testV1997.mdb', 'Access 97 (.mdb)'],
      ['V2000/testV2000.mdb', 'Access 2000–2003 (.mdb)'],
      ['V2003/testV2003.mdb', 'Access 2000–2003 (.mdb)'],
      ['V2007/testV2007.accdb', 'Access 2007 or later (.accdb)'],
      ['V2010/testV2010.accdb', 'Access 2010 or later (.accdb)'],
      ['V2019/extDateTestV2019.accdb', 'Access 2019 or later (.accdb)'],
    ])('names the format of %s', async (file, format) => {
      const info = await open(jackcess(file));
      expect(info.format).toBe(format);
      expect(info.tables.length).toBeGreaterThan(0);
    });

    it('reads a Large Number column, which makes a file "Access 2016 or later"', async () => {
      const info = await open(corpusPath('mdb-reader/test/data/V2016/bigint.accdb'));
      expect(info.format).toBe('Access 2016 or later (.accdb)');
      expect(allRows(info, 'Table')).toEqual([[1, 42]]);
    });

    it('rejects a Microsoft Money file', async () => {
      await expect(openDatabase(await openAsBlob(encrypted('money2001.mny')))).rejects.toMatchObject({ code: 'not-access' });
    });
  });

  describe('column order', () => {
    const reader = (name: string): string => corpusPath(`mdb-reader/test/data/V2016/${name}`);

    it('lists a column that was inserted between two others where Access shows it', async () => {
      const info = await open(reader('withinsertedcol.accdb'));
      // mdbtools lists columns in the order they were created: col1, col2, col3.
      expect(info.tables[0].columns.map((column) => column.name)).toEqual(['col1', 'col3', 'col2']);
      expect(allRows(info, 'Table1')).toEqual([[true, false, true]]);
    });

    it('keeps the designed order after columns were deleted and added again', async () => {
      const info = await open(reader('withdeletedcol.accdb'));
      expect(info.tables.map((table) => table.name)).toEqual(['Table1']);
      expect(info.tables[0].columns.map((column) => column.name)).toEqual([
        'col1',
        'col2',
        'col3',
        'col5',
        'col6',
        'col7',
        'col8',
      ]);
      expect(allRows(info, 'Table1')).toEqual([[0, 1, 2, 4, 5, 6, 7]]);
    });
  });

  describe('attachment and multi-value columns', () => {
    it('shows the attached files and the chosen values, and hides the version-history column', async () => {
      const info = await open(jackcess('V2007/complexDataTestV2007.accdb'));
      expect(info.tables[0].columns.map((column) => [column.name, column.type])).toEqual([
        ['id', 'text'],
        ['memo-data', 'long-text'],
        ['append-memo-data', 'long-text'],
        ['multi-value-data', 'multi-value'],
        ['attach-data', 'attachment'],
      ]);
      expect(allRows(info, 'Table1')).toEqual([
        ['row1', null, null, null, null],
        ['row2', 'row2-memo', 'row2-memo', 'value1; value4', 'test_data.txt (38 bytes); test_data2.txt (43 bytes)'],
        ['row3', 'row3-memo', 'row3-memo-again', 'value1; value2; value3; value4', null],
        ['row4', 'row4-memo', 'row4-memo', null, 'test_data2.txt (43 bytes)'],
      ]);
    });
  });

  describe('calculated columns', () => {
    it('reads the stored results, and counts rows from the data rather than the stale tally', async () => {
      const info = await open(jackcess('V2010/calcFieldTestV2010.accdb'));
      // The table's own row count says 3.
      expect(info.tables[0].rowCount).toBe(4);
      expect(allRows(info, 'Table1')).toEqual([
        [1, 'Bruce', 'Wayne', 'Wayne, Bruce', 'Gotham', 12, 1000000, 83333.3333, true, 'Wayne, Bruce=Wayne, Bruce', 19230.7692307692, 1000000, true, 50.325, 50.325, 2583.2092, '56505085819.42479129657228018'],
        [2, 'Bart', 'Simpson', 'Simpson, Bart', 'Springfield', 13, -1, -0.0833, false, 'Simpson, Bart=Simpson, Bart', -0.0192307692307692, -1, true, -36.2222, -36.2222, 0.0035889593, '-0.0784734499180612994241100748'],
        [3, 'John', 'Doe', 'Doe, John', 'Nowhere', 9, 0, 0, false, 'Doe, John=Doe, John', 0, 0, true, 0.0123, 0.0123, 0, 0],
        [4, 'Test', 'User', 'User, Test', 'Hockessin', 10, 100, 8.3333, false, 'User, Test=User, Test', 1.92307692307692, 100, true, '102030405060.654321', '102030405060.654321', 1.27413e-10, '0.000000278701928982421698083'],
      ]);
    });
  });

  describe('dates far from today', () => {
    it('reads dates before the Gregorian calendar the way Access shows them', async () => {
      const info = await open(jackcess('V2007/oldDatesV2007.accdb'));
      // mdbtools cannot print these; the Jackcess tests expect exactly these days.
      expect(allRows(info, 'Table1').map(([, date]) => (date instanceof Date ? date.toISOString().slice(0, 10) : date))).toEqual([
        '1582-10-15',
        '1582-10-14',
        '1492-01-10',
        '1392-01-10',
      ]);
    });

    it('reads Date/Time Extended values, and the time of day of a date before 1899', async () => {
      const info = await open(jackcess('V2019/extDateTestV2019.accdb'));
      // DateExtStr is the same moment as Access wrote it out, e.g. "6/14/100 12:45:00.1234567 PM".
      const rows = new Map(allRows(info, 'Table1').map((row) => [row[1], row]));
      expect(rows.get('row6')?.slice(2, 5)).toEqual([
        '2021-06-14 22:45:12.3456789',
        new Date('2021-06-14T22:45:12Z'),
        '6/14/2021 10:45:12.3456789 PM',
      ]);
      expect(rows.get('row8')?.slice(2, 5)).toEqual([
        '0100-06-14 12:45:00.1234567',
        new Date('0100-06-14T12:45:00Z'),
        '6/14/100 12:45:00.1234567 PM',
      ]);
      expect(rows.get('row7')?.[3]).toEqual(new Date('1765-06-14T12:45:00Z'));
      expect(rows.get('row5')?.slice(2, 4)).toEqual([null, null]);
    });
  });

  describe('Date/Time fields that hold only a time', () => {
    it('reads a time-of-day column as times', async () => {
      const info = await open(ucanaccess('parameters.accdb'));
      expect(allRows(info, 'TimeValues')).toEqual([[1, '12:00:01', 'one second past noon']]);
    });

    it('keeps each value readable in a column that mixes dates and bare times', async () => {
      const info = await open(jackcess('V2003/testIndexCodesV2003.mdb'));
      const values = new Map(allRows(info, 'Table6').map(([name, value]) => [name, value]));
      expect(values.get('row9')).toBe('00:00:30');
      expect(values.get('row21')).toBe('05:15:07');
      expect(values.get('row20')).toEqual(new Date('2007-03-03T15:13:00Z'));
      expect(values.get('row22')).toEqual(new Date('1999-11-11T00:00:00Z'));
      expect(values.get('row4')).toEqual(new Date('1805-06-12T00:00:00Z'));
      expect(values.get('row12')).toBeNull();
    });
  });

  describe('text in a legacy code page', () => {
    it('reads an Access 97 file whose text is not in the code page it records, given the right one', async () => {
      const asRecorded = await open(ucanaccess('charsetGBK.mdb'));
      expect(asRecorded.codePage).toBe(1252);
      expect(allRows(asRecorded, 'table1')).toEqual([[2, 'GBK±àÂë']]);

      const chinese = await open(ucanaccess('charsetGBK.mdb'), { codePage: 936 });
      expect(allRows(chinese, 'table1')).toEqual([[2, 'GBK编码']]);
    });
  });

  describe('the Access 97 Northwind sample', () => {
    it('lists its tables, including one with a name outside ASCII, and not its reports', async () => {
      const info = await open(corpusPath('mdbtestdata/data/nwind.mdb'));
      expect(info.tables.map((table) => [table.name, table.rowCount])).toEqual([
        ['Categories', 8],
        ['Customers', 91],
        ['Employees', 9],
        ['Order Details', 2155],
        ['Orders', 830],
        ['Products', 77],
        ['Shippers', 3],
        ['Suppliers', 29],
        ['Umsätze', 830],
      ]);
      // mdbtools takes this file's reports for linked tables.
      expect(info.linkedTables).toEqual([]);
    });

    it('reads text, a hyperlink and an embedded picture', async () => {
      const info = await open(corpusPath('mdbtestdata/data/nwind.mdb'));
      expect(allRows(info, 'Categories')[0]).toEqual([
        1,
        'Beverages',
        'Soft drinks, coffees, teas, beers, and ales',
        '[OLE object, 10.5 KB]',
      ]);
      const supplier = allRows(info, 'Suppliers')[1];
      expect(supplier.slice(0, 3)).toEqual([2, 'New Orleans Cajun Delights', 'Shelley Burke']);
      expect(supplier.at(-1)).toBe('CAJUN.HTM');
    });
  });

  describe('linked tables', () => {
    it('reports a table linked to another Access file with the path of that file', async () => {
      const info = await open(jackcess('V2007/linkerTestV2007.accdb'));
      expect(info.linkedTables).toEqual([{ name: 'Table2', source: 'Z:\\jackcess_test\\linkeeTest.accdb' }]);
    });

    it('reports a table on a database server without the sign-in name and password stored with it', async () => {
      const info = await open(jackcess('V2007/odbcLinkerTestV2007.accdb'));
      expect(info.linkedTables).toEqual([
        { name: 'Ordrar', source: 'DSN=Magnapinna;Description=Safexit;APP=Microsoft Office;DATABASE=safexit' },
      ]);
    });
  });
});

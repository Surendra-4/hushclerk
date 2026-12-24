import { describe, expect, it } from 'vitest';
import { writeCsv, type CellValue, type CsvOptions, type SheetColumn } from '../src/index';

function utc(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second));
}

/** The lines of the CSV written for one column `h` and these values, without the header line. */
async function written(values: CellValue[], column: Partial<SheetColumn> = {}, options?: CsvOptions): Promise<string> {
  const csv = await writeCsv({ columns: [{ header: 'h', ...column }], rows: values.map((value) => [value]) }, options);
  const text = await csv.text();
  return text.slice(text.indexOf('\r\n') + 2);
}

describe('writeCsv', () => {
  it('writes a header line and a line per row, comma-separated, ending in CRLF, after a byte-order mark', async () => {
    const csv = await writeCsv({
      columns: [{ header: 'Name' }, { header: 'Salary' }, { header: 'Active' }],
      rows: [
        ['Ramesh Kumar', 45000.5, true],
        ['Zoë', -3, false],
      ],
    });

    expect(csv.type).toBe('text/csv;charset=utf-8');
    const bytes = new Uint8Array(await csv.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe('Name,Salary,Active\r\nRamesh Kumar,45000.5,TRUE\r\nZoë,-3,FALSE\r\n');
  });

  it('leaves the byte-order mark out when asked', async () => {
    const csv = await writeCsv({ columns: [{ header: 'Name' }], rows: [['Zoë']] }, { bom: false });

    expect([...new Uint8Array(await csv.arrayBuffer())]).toEqual([...new TextEncoder().encode('Name\r\nZoë\r\n')]);
  });

  it('quotes a field that holds the delimiter, a quote or a line break, and no other', async () => {
    const csv = await writeCsv(
      {
        columns: [{ header: 'a,b' }, { header: 'say "hi"' }, { header: 'plain' }],
        rows: [
          ['one\r\ntwo', 'lf\nonly', 'cr\ronly'],
          [' spaces kept ', "it's; fine\tas is", '"'],
        ],
      },
      { bom: false },
    );

    expect(await csv.text()).toBe(
      '"a,b","say ""hi""",plain\r\n' +
        '"one\r\ntwo","lf\nonly","cr\ronly"\r\n' +
        ' spaces kept ,it\'s; fine\tas is,""""\r\n',
    );
  });

  it('separates with a semicolon or a tab when asked, and quotes for that delimiter', async () => {
    const sheet = { columns: [{ header: 'a;b' }, { header: 'c,d' }, { header: 'e\tf' }], rows: [[1.5, 'x', null]] };

    expect(await (await writeCsv(sheet, { delimiter: ';', bom: false })).text()).toBe('"a;b";c,d;e\tf\r\n1.5;x;\r\n');
    expect(await (await writeCsv(sheet, { delimiter: '\t', bom: false })).text()).toBe('a;b\tc,d\t"e\tf"\r\n1.5\tx\t\r\n');
  });

  it('writes nothing for a missing value and pads short rows to the header', async () => {
    const csv = await writeCsv(
      {
        columns: [{ header: 'a' }, { header: 'b' }, { header: 'c' }],
        rows: [[null, undefined, Number.NaN], [Number.POSITIVE_INFINITY, new Date(Number.NaN), ''], [], ['only a'], [1, 2, 3, 4]],
      },
      { bom: false },
    );

    expect(await csv.text()).toBe('a,b,c\r\n,,\r\n,,\r\n,,\r\nonly a,,\r\n1,2,3,4\r\n');
  });

  it('writes dates from their UTC fields, with the time of day when the column or the value has one', async () => {
    const dates = [utc(2024, 2, 29), utc(2024, 2, 29, 13, 5, 9), utc(987, 6, 5), new Date(Date.UTC(1999, 11, 31, 23, 59, 59, 999))];

    expect(await written(dates)).toBe('2024-02-29\r\n2024-02-29 13:05:09\r\n0987-06-05\r\n1999-12-31 23:59:59\r\n');
    expect(await written(dates, { type: 'date' })).toBe('2024-02-29\r\n2024-02-29\r\n0987-06-05\r\n1999-12-31\r\n');
    expect(await written(dates, { type: 'datetime' })).toBe(
      '2024-02-29 00:00:00\r\n2024-02-29 13:05:09\r\n0987-06-05 00:00:00\r\n1999-12-31 23:59:59\r\n',
    );
  });

  it('applies a column type only where it loses nothing', async () => {
    const values: CellValue[] = ['007', ' 12.50 ', '1e3', 'n/a', 'TRUE', 42, true, utc(2020, 1, 2)];

    expect(await written(values, { type: 'text' })).toBe('007\r\n 12.50 \r\n1e3\r\nn/a\r\nTRUE\r\n42\r\nTRUE\r\n2020-01-02\r\n');
    expect(await written(values, { type: 'number' })).toBe('7\r\n12.5\r\n1000\r\nn/a\r\nTRUE\r\n42\r\nTRUE\r\n2020-01-02\r\n');
    expect(await written(['true', ' False ', 'yes', 0], { type: 'boolean' })).toBe('TRUE\r\nFALSE\r\nyes\r\n0\r\n');
  });

  it('keeps a lone empty field apart from a blank line', async () => {
    expect(await written([null, '', 'x'])).toBe('""\r\n""\r\nx\r\n');
  });

  it('quotes a first header "ID" when there is no byte-order mark, because Excel would take the file for SYLK', async () => {
    const sheet = { columns: [{ header: 'ID' }, { header: 'ID2' }], rows: [[1, 2]] };

    expect(await (await writeCsv(sheet, { bom: false })).text()).toBe('"ID",ID2\r\n1,2\r\n');
    // Blob.text() drops the mark that keeps "ID" from being the first two bytes.
    expect(await (await writeCsv(sheet)).text()).toBe('ID,ID2\r\n1,2\r\n');
  });

  it('reads its rows from a stream, across many chunks', async () => {
    const count = 60_000;
    async function* rows(): AsyncGenerator<CellValue[]> {
      for (let n = 0; n < count; n++) yield [n, `row "${n}"`];
    }

    const text = await (await writeCsv({ columns: [{ header: 'n' }, { header: 'label' }], rows: rows() }, { bom: false })).text();

    const lines = text.split('\r\n');
    expect(lines).toHaveLength(count + 2);
    expect(lines[0]).toBe('n,label');
    expect(lines[1]).toBe('0,"row ""0"""');
    expect(lines[count]).toBe(`${count - 1},"row ""${count - 1}"""`);
    expect(lines[count + 1]).toBe('');
  });
});

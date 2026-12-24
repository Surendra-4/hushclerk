import { closeSync, mkdtempSync, openAsBlob, openSync, rmSync, truncateSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AccessError, closeDatabase, openDatabase, readRows, type AccessCell, type OpenProgress } from '../src/index';
import { allRows, fixture, fixtureBytes, open } from './support';

const ACCDB = 'every-type.accdb';
const PAGE = 4096;

async function codeOf(file: Blob): Promise<string> {
  try {
    await openDatabase(file);
  } catch (error) {
    if (error instanceof AccessError) return error.code;
    throw error;
  }
  throw new Error('The file opened');
}

describe('files that are not Access databases', () => {
  it.each([
    ['an empty file', new Uint8Array(0)],
    ['a text file', new TextEncoder().encode('ID,Name\r\n1,Asha\r\n')],
    ['a zip archive', Uint8Array.of(0x50, 0x4b, 0x03, 0x04, ...new Uint8Array(6000))],
    ['a file of zeros', new Uint8Array(3 * PAGE)],
  ])('rejects %s as not-access', async (_, bytes) => {
    expect(await codeOf(new Blob([bytes]))).toBe('not-access');
  });

  it('says so for a Microsoft Money file, which is the same format under another name', async () => {
    const bytes = fixtureBytes('members-password.mdb');
    bytes.set(new TextEncoder().encode('MSISAM Database'), 4);
    await expect(openDatabase(new Blob([bytes]))).rejects.toMatchObject({
      code: 'not-access',
      message: expect.stringContaining('Money'),
    });
  });
});

describe('files this package cannot open', () => {
  it('rejects a format newer than it knows as unsupported-version', async () => {
    const bytes = fixtureBytes(ACCDB);
    bytes[0x14] = 9;
    expect(await codeOf(new Blob([bytes]))).toBe('unsupported-version');
  });

  it('rejects a file larger than Access allows as too-large, without reading it', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'odt-access-'));
    const path = join(folder, 'huge.accdb');
    try {
      const handle = openSync(path, 'w');
      writeSync(handle, fixtureBytes(ACCDB).subarray(0, PAGE));
      closeSync(handle);
      // A sparse file: 2 GB and one page long, taking one page of disk.
      truncateSync(path, 2 * 1024 ** 3 + PAGE);
      expect(await codeOf(await openAsBlob(path))).toBe('too-large');
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

describe('damaged files', () => {
  it.each([
    ['inside its first page', 1000],
    ['before its list of tables', 2 * PAGE],
    ['inside its list of tables', 40 * PAGE],
  ])('rejects a file that ends %s as damaged', async (_, length) => {
    expect(await codeOf(new Blob([fixtureBytes(ACCDB).subarray(0, length)]))).toBe('damaged');
  });

  it('rejects a file whose list of tables is overwritten as damaged', async () => {
    const bytes = fixtureBytes(ACCDB);
    bytes.fill(0, 2 * PAGE, 3 * PAGE);
    expect(await codeOf(new Blob([bytes]))).toBe('damaged');
  });

  it('opens a file cut short near its end, says which tables suffered, and reads what is left', async () => {
    const whole = await open(await fixture(ACCDB));
    const original = new Map<string, AccessCell[][]>(
      whole.tables.map((table) => [table.name, allRows(whole, table.name)]),
    );
    const bytes = fixtureBytes(ACCDB);
    const cut = await open(new Blob([bytes.subarray(0, Math.floor(bytes.length * 0.9))]));

    const affected = [...cut.unreadableTables, ...cut.incompleteTables];
    expect(affected.length).toBeGreaterThan(0);
    for (const name of cut.incompleteTables) expect(cut.tables.map((table) => table.name)).toContain(name);
    for (const name of cut.unreadableTables) expect(cut.tables.map((table) => table.name)).not.toContain(name);

    let rowsLeft = 0;
    for (const table of cut.tables) {
      const rows = readRows(cut.id, table.name, 0, table.rowCount);
      expect(rows).toHaveLength(table.rowCount);
      rowsLeft += rows.length;
      for (const row of rows) {
        // What is read is either a row of the whole file, or says plainly that it could not be read.
        const intact = original.get(table.name)?.some((candidate) => JSON.stringify(candidate) === JSON.stringify(row));
        expect(intact === true || row.includes('[cannot be read]'), `${table.name} ${JSON.stringify(row)}`).toBe(true);
      }
    }
    expect(rowsLeft).toBeGreaterThan(0);
    expect(rowsLeft).toBeLessThan([...original.values()].reduce((sum, rows) => sum + rows.length, 0));
  });

  it('shows a value whose pages are gone as "[cannot be read]" and keeps the rest of the row', async () => {
    const whole = await open(await fixture(ACCDB));
    const longTextAt = whole.tables.find((table) => table.name === 'Every type')?.columns.findIndex((column) => column.name === 'Long text');
    const bytes = fixtureBytes(ACCDB);
    // The 33,000-character text is stored in pieces on pages of its own: wipe every page that holds one.
    const piece = Buffer.from('Long text. Long text. ', 'utf16le');
    for (let page = 3; page * PAGE < bytes.length; page++) {
      const start = page * PAGE;
      if (Buffer.from(bytes.buffer, start, PAGE).includes(piece)) bytes.fill(0, start, start + PAGE);
    }
    const damaged = await open(new Blob([bytes]));
    const row = allRows(damaged, 'Every type').find((candidate) => candidate[0] === 'extremes');
    expect(row?.[longTextAt ?? -1]).toBe('[cannot be read]');
    expect(row?.[1]).toBe('0123456789'.repeat(4));
  });
});

describe('progress while opening', () => {
  it('reports the bytes read, ending at the size of the file', async () => {
    const file = await fixture(ACCDB);
    const events: OpenProgress[] = [];
    const info = await openDatabase(file, {}, (progress) => events.push(progress));
    closeDatabase(info.id);
    expect(info.tables).toHaveLength(5);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.phase === 'reading' && event.total === file.size)).toBe(true);
    expect(events.at(-1)?.done).toBe(file.size);
  });

  it('stops the opening when the callback throws, with what it threw', async () => {
    const attempt = openDatabase(await fixture(ACCDB), {}, () => {
      throw new Error('another file was chosen');
    });
    await expect(attempt).rejects.toThrow('another file was chosen');
  });
});

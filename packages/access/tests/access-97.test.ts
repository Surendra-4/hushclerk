import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/index';
import { allRows, fixture, fixtureBytes, open } from './support';

/** From the Jackcess test suite (Apache-2.0): a database in the Access 97 format. */
const FILE = 'jackcess-testV1997.mdb';

/** "Привет!" in Windows code page 1251, the same length as the "abcdefg" it replaces. */
const CYRILLIC = Uint8Array.of(0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x21);

function withCyrillicText(): Blob {
  const bytes = fixtureBytes(FILE);
  const at = Buffer.from(bytes.buffer).indexOf('abcdefg', 0, 'latin1');
  bytes.set(CYRILLIC, at);
  return new Blob([bytes]);
}

describe('an Access 97 database', () => {
  it('opens, with its format and the code page its text was read with', async () => {
    const info = await open(await fixture(FILE));
    expect(info.format).toBe('Access 97 (.mdb)');
    expect(info.codePage).toBe(1252);
    expect(info.tables.map((table) => [table.name, table.rowCount])).toEqual([
      ['Table1', 2],
      ['Table2', 0],
      ['Table3', 0],
      ['Table4', 0],
    ]);
  });

  it('reads its rows', async () => {
    const info = await open(await fixture(FILE));
    expect(info.tables[0].columns.map((column) => [column.name, column.typeLabel, column.size])).toEqual([
      ['A', 'Short text', 50],
      ['B', 'Short text', 100],
      ['C', 'Number (byte)', undefined],
      ['D', 'Number (integer)', undefined],
      ['E', 'Number (long integer)', undefined],
      ['F', 'Number (double)', undefined],
      ['G', 'Date/Time', undefined],
      ['H', 'Currency', undefined],
      ['I', 'Yes/No', undefined],
    ]);
    expect(allRows(info, 'Table1')).toEqual([
      ['a', 'b', 0, 0, 0, 0, new Date('1981-12-12T00:00:00Z'), 0, false],
      ['abcdefg', 'hijklmnop', 2, 222, 333_333_333, 444.555, new Date('1974-09-21T00:00:00Z'), 3.5, true],
    ]);
  });
});

describe('an Access 97 database password', () => {
  /**
   * Access 97 keeps the password at offset 0x42 of the file, XORed with these bytes: the key
   * every Access 97 password-recovery note quotes. Written from that description, not through
   * this package, so the test would catch a wrong reading of the header.
   */
  const KEY = [0x86, 0xfb, 0xec, 0x37, 0x5d, 0x44, 0x9c, 0xfa, 0xc6, 0x5e, 0x28, 0xe6, 0x13];

  function withPassword(password: string): Blob {
    const bytes = fixtureBytes(FILE);
    for (let at = 0; at < password.length; at++) bytes[0x42 + at] = password.charCodeAt(at) ^ KEY[at];
    return new Blob([bytes]);
  }

  it('is asked for, checked, and then opens the file', async () => {
    await expect(openDatabase(withPassword('Sesame97'))).rejects.toMatchObject({ code: 'password-required' });
    await expect(openDatabase(withPassword('Sesame97'), { password: 'sesame97' })).rejects.toMatchObject({
      code: 'wrong-password',
    });
    const info = await open(withPassword('Sesame97'), { password: 'Sesame97' });
    expect(allRows(info, 'Table1')).toHaveLength(2);
  });
});

describe('text in a legacy code page', () => {
  it('is read in the code page the file records unless another is given', async () => {
    const western = await open(withCyrillicText());
    expect(allRows(western, 'Table1')[1][0]).toBe('Ïðèâåò!');

    const cyrillic = await open(withCyrillicText(), { codePage: 1251 });
    expect(cyrillic.codePage).toBe(1251);
    expect(allRows(cyrillic, 'Table1')[1][0]).toBe('Привет!');
  });

  it('rejects a code page it cannot decode', async () => {
    await expect(openDatabase(await fixture(FILE), { codePage: 12345 })).rejects.toBeInstanceOf(RangeError);
  });

  it('ignores the code page for later formats, which store Unicode', async () => {
    const info = await open(await fixture('every-type.accdb'), { codePage: 1251 });
    expect(info).not.toHaveProperty('codePage');
    expect(allRows(info, 'Students')[1][1]).toBe('王小明');
  });
});

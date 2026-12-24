import { describe, expect, it } from 'vitest';
import { AccessError, openDatabase } from '../src/index';
import { allRows, fixture, open } from './support';

/** An Access 2000 .mdb written by scripts/MakeFixtures.java, with this database password. */
const FILE = 'members-password.mdb';
const PASSWORD = 's3cret पासवर्ड';

describe('a password-protected .mdb', () => {
  it('asks for the password when none is given', async () => {
    const attempt = openDatabase(await fixture(FILE));
    await expect(attempt).rejects.toBeInstanceOf(AccessError);
    await expect(attempt).rejects.toMatchObject({ name: 'AccessError', code: 'password-required' });
  });

  it('rejects a wrong password, including one that differs only in case', async () => {
    for (const password of ['nope', '', PASSWORD.toUpperCase(), `${PASSWORD} `]) {
      await expect(openDatabase(await fixture(FILE), { password }), password).rejects.toMatchObject({
        code: 'wrong-password',
      });
    }
  });

  it('opens with the right password', async () => {
    const info = await open(await fixture(FILE), { password: PASSWORD });
    expect(info.format).toBe('Access 2000–2003 (.mdb)');
    expect(info.tables.map((table) => table.name)).toEqual(['Members']);
    expect(allRows(info, 'Members')).toEqual([
      [1, 'Meera Nair', 'Kochi', new Date('2019-06-01T00:00:00Z'), 1500, true, 'https://meera.example', 'Founder member.'],
      [2, 'Søren Kjærgaard', 'København', new Date('2020-02-29T10:15:00Z'), 0, false, null, null],
      [
        3,
        'Дмитрий Иванов',
        'Санкт-Петербург',
        new Date('2021-12-31T00:00:00Z'),
        250.75,
        true,
        'Portfolio (https://example.org/d#work)',
        'About me. '.repeat(500),
      ],
    ]);
  });

  it('counts the size of a short text in characters, not bytes', async () => {
    const info = await open(await fixture(FILE), { password: PASSWORD });
    expect(info.tables[0].columns.slice(1, 3)).toEqual([
      { name: 'Name', type: 'text', typeLabel: 'Short text', size: 50 },
      { name: 'City', type: 'text', typeLabel: 'Short text', size: 50 },
    ]);
  });
});

describe('a password that is not needed', () => {
  it('is ignored', async () => {
    const info = await open(await fixture('every-type.accdb'), { password: 'anything' });
    expect(info.tables).toHaveLength(5);
  });
});

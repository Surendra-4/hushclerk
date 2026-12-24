import { describe, expect, it } from 'vitest';
import { exportProblem, missingRows, openProblem, rowsProblem } from './problems';

/** An error as it arrives from the worker: a plain Error that carries the engine's code. */
const coded = (code: string, message = 'from the engine'): Error => Object.assign(new Error(message), { code });

const records = { name: 'records.mdb', size: 4_096_000 };

/** Every code the engine rejects an opening with, except the two the password form answers. */
const OPEN_CODES = ['not-access', 'unsupported-version', 'unsupported-encryption', 'damaged', 'too-large'];

describe('openProblem', () => {
  it('has a sentence of its own, and a way forward, for every reason the engine gives', () => {
    const problems = OPEN_CODES.map((code) => openProblem(coded(code), records));

    expect(new Set(problems.map((problem) => problem.message)).size).toBe(OPEN_CODES.length);
    for (const { message, advice } of problems) {
      expect(message).toContain('records.mdb');
      expect(advice).not.toBe('');
    }
  });

  it('says in plain words that a file is not an Access database, or is damaged', () => {
    expect(openProblem(coded('not-access'), { name: 'budget.xlsx', size: 9000 }).message).toBe(
      'budget.xlsx is not an Access database.',
    );
    expect(openProblem(coded('damaged'), records).message).toBe('records.mdb is damaged and cannot be read.');
  });

  it('never repeats the engine’s own wording', () => {
    for (const code of OPEN_CODES) {
      const { message, advice } = openProblem(coded(code, 'ENGINE WORDS'), records);
      expect(message + advice).not.toContain('ENGINE WORDS');
    }
  });

  it('recognises the lock file Access leaves beside an open database', () => {
    const problem = openProblem(coded('not-access'), { name: 'Records.LACCDB', size: 64 });

    expect(problem.message).toBe('Records.LACCDB is a lock file, not the database itself.');
    expect(problem.advice).toContain('.accdb or .mdb');
  });

  it('tells someone who added the ZIP to unzip it', () => {
    expect(openProblem(coded('not-access'), { name: 'records.zip', size: 9000 })).toEqual({
      message: 'records.zip is a ZIP file.',
      advice: 'Unzip it first, then choose the .accdb or .mdb file that was inside.',
    });
  });

  it('tells a file larger than Access allows from one the browser has no memory for', () => {
    const impossible = openProblem(coded('too-large'), { name: 'archive.mdb', size: 3 * 1024 ** 3 });
    const heavy = openProblem(coded('too-large'), { name: 'archive.mdb', size: 1.5 * 1024 ** 3 });

    expect(impossible.message).toBe('archive.mdb is larger than an Access database can be, which is 2 GB.');
    expect(heavy.message).toBe('archive.mdb is too large for this browser to hold in memory.');
  });

  it('says when the browser could not read the file at all', () => {
    const moved = Object.assign(new Error('A requested file could not be read'), { name: 'NotReadableError' });

    expect(openProblem(moved, records).message).toBe('records.mdb could not be read from your computer.');
  });

  it('says so when the tool itself stopped, and for anything it does not recognise', () => {
    expect(openProblem(coded('worker-crashed'), records).message).toBe('The tool stopped before records.mdb was open.');
    expect(openProblem(new TypeError('unexpected'), records)).toEqual({
      message: 'records.mdb could not be opened.',
      advice: 'Reload the page and try again.',
    });
    expect(openProblem('not even an error', records).message).toBe('records.mdb could not be opened.');
  });
});

describe('missingRows', () => {
  it('says that rows are missing, why, and that the rest are shown and exported', () => {
    const { message, advice } = missingRows('Attendance');

    expect(message).toBe('Some rows of Attendance are missing from this file.');
    expect(advice).toContain('The rows that remain are shown');
  });
});

describe('rowsProblem', () => {
  it('names the table and says how to carry on', () => {
    expect(rowsProblem('Fees')).toEqual({
      message: 'Some rows of Fees could not be fetched.',
      advice: 'Open the database again to carry on.',
    });
  });
});

describe('exportProblem', () => {
  it('says that nothing was downloaded', () => {
    expect(exportProblem(new Error('unexpected'))).toEqual({
      message: 'The export stopped before the file was ready.',
      advice: 'Nothing was downloaded. Try again.',
    });
  });

  it('says to open the database again when the tool itself stopped, since the database went with it', () => {
    const problem = exportProblem(coded('worker-crashed'));

    expect(problem.message).toBe('The tool stopped before the file was ready.');
    expect(problem.advice).toContain('Nothing was downloaded. Open the database again');
  });
});

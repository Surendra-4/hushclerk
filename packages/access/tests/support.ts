import { existsSync, openAsBlob, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import { closeDatabase, openDatabase, readRows, type AccessCell, type DatabaseInfo, type OpenOptions } from '../src/index';

const FIXTURES = join(import.meta.dirname, 'fixtures');
/** Sample databases fetched by scripts/fetch-corpus.sh. They are not in the repository. */
const CORPUS = join(import.meta.dirname, '../corpus');

export const hasCorpus = existsSync(join(CORPUS, 'jackcess'));

export function fixturePath(name: string): string {
  return join(FIXTURES, name);
}

export function corpusPath(path: string): string {
  return join(CORPUS, path);
}

/** A fixture as the browser would hand it over: a Blob backed by the file. */
export function fixture(name: string): Promise<Blob> {
  return openAsBlob(fixturePath(name));
}

/** A fixture's bytes, for tests that damage a copy. */
export function fixtureBytes(name: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(fixturePath(name)));
}

const opened: number[] = [];

/** Opens a database that is closed again when the test ends. */
export async function open(file: Blob | string, options?: OpenOptions): Promise<DatabaseInfo> {
  const blob = typeof file === 'string' ? await openAsBlob(file) : file;
  const info = await openDatabase(blob, options);
  opened.push(info.id);
  return info;
}

afterEach(() => {
  for (const id of opened.splice(0)) closeDatabase(id);
});

/** Every row of a table. */
export function allRows(info: DatabaseInfo, table: string): AccessCell[][] {
  const rowCount = info.tables.find((candidate) => candidate.name === table)?.rowCount ?? 0;
  return readRows(info.id, table, 0, rowCount);
}

/** One row of a table as an object keyed by column name, found by the value of its first column. */
export function rowByKey(info: DatabaseInfo, table: string, key: AccessCell): Record<string, AccessCell> {
  const columns = info.tables.find((candidate) => candidate.name === table)?.columns ?? [];
  const row = allRows(info, table).find((candidate) => candidate[0] === key);
  if (row === undefined) throw new Error(`No row "${String(key)}" in ${table}`);
  return Object.fromEntries(columns.map((column, index) => [column.name, row[index]]));
}

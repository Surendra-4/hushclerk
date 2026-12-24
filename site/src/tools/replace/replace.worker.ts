import { expose } from '@odt/app-kit';
import type { OutputFile } from '@odt/app-kit';
import { apply, scan } from '@odt/replace';
import { writeCsv } from '@odt/sheets';
import { createZip } from '@odt/zip';
import { CHANGES_HEADERS, CHANGES_NAME, NOT_CHANGED_HEADERS, NOT_CHANGED_NAME } from './report';
import type { ChangeRow, NotChangedRow } from './report';

const columns = (headers: readonly string[]): { header: string }[] => headers.map((header) => ({ header }));

const api = {
  /** Answers once the worker's code has loaded, which is how the page learns that a new worker can take over. */
  ready(): true {
    return true;
  },

  scan,
  apply,

  /** The reports of a finished job as CSV files. not-changed.csv is left out when it would be empty. */
  async reports(changes: ChangeRow[], notChanged: NotChangedRow[]): Promise<OutputFile[]> {
    const files: OutputFile[] = [
      { name: CHANGES_NAME, data: await writeCsv({ columns: columns(CHANGES_HEADERS), rows: changes }) },
    ];
    if (notChanged.length > 0) {
      const data = await writeCsv({ columns: columns(NOT_CHANGED_HEADERS), rows: notChanged });
      files.push({ name: NOT_CHANGED_NAME, data });
    }
    return files;
  },

  /** One archive of `files`, stored as they are: office files are compressed already. */
  zip(files: OutputFile[]): Promise<Blob> {
    return createZip(files);
  },
};

export type ReplaceApi = typeof api;

expose(api);

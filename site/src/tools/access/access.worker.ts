import { closeDatabase, exportTables, openDatabase, readRows } from '@odt/access';
import type { AccessCell, DatabaseInfo, ExportProgress, ExportedFile, OpenProgress } from '@odt/access';
import { expose } from '@odt/app-kit';
import type { ExportRequest } from './export-plan';

/**
 * Rejects work the page has turned away from: an opening overtaken by another file, an export
 * that was cancelled. The page tells it from a failure by its code.
 */
class WorkStopped extends Error {
  override readonly name = 'WorkStopped';
  readonly code = 'stopped';

  constructor() {
    super('The work was stopped');
  }
}

/** The one database this worker holds. It stays in memory here for as long as the page shows it. */
let database: DatabaseInfo | undefined;
/** Counts openings and closings, so that an opening still under way can tell it has been overtaken. */
let openTurn = 0;
/** Counts exports started and stopped, so that an export still under way can tell it is no longer wanted. */
let exportTurn = 0;

const channel = new MessageChannel();
const paused: (() => void)[] = [];
channel.port1.onmessage = (): void => paused.shift()?.();

/**
 * Resolves once the worker has dealt with the messages already waiting for it: rows the table on
 * screen asks for, or a cancel. A message to itself gets in line behind them, and unlike a timer
 * is not slowed down when it is used over and over.
 */
function afterWaitingMessages(): Promise<void> {
  return new Promise((resolve) => {
    paused.push(resolve);
    channel.port2.postMessage(null);
  });
}

function opened(): DatabaseInfo {
  if (database === undefined) throw new RangeError('No database is open');
  return database;
}

function release(): void {
  openTurn++;
  exportTurn++;
  if (database !== undefined) closeDatabase(database.id);
  database = undefined;
}

const api = {
  /**
   * Opens `file` in place of whatever was open, and resolves to its tables. An opening that is
   * overtaken by another call to `open` or `close` rejects with code 'stopped'; otherwise it
   * rejects as the engine does, with an AccessError code.
   */
  async open(
    file: Blob,
    password: string | undefined,
    onProgress: (progress: OpenProgress) => void,
  ): Promise<DatabaseInfo> {
    release();
    const turn = openTurn;
    let reported = '';
    const info = await openDatabase(file, password === undefined ? {} : { password }, (progress) => {
      // The engine stops reading a file when its progress callback throws.
      if (turn !== openTurn) throw new WorkStopped();
      // A message per whole percent, not per block read.
      const step = `${progress.phase} ${Math.floor((progress.done / progress.total) * 100)}`;
      if (step === reported) return;
      reported = step;
      onProgress(progress);
    });
    if (turn !== openTurn) {
      closeDatabase(info.id);
      throw new WorkStopped();
    }
    database = info;
    return info;
  },

  /** Lets go of the database and its memory, and stops an opening or an export that is under way. */
  close(): void {
    release();
  },

  /** Rows `offset` to `offset + limit` of a table of the open database. */
  rows(table: string, offset: number, limit: number): AccessCell[][] {
    return readRows(opened().id, table, offset, limit);
  },

  /**
   * Writes tables of the open database to a file. The engine waits for what its progress callback
   * returns, so between batches of rows the worker answers its other calls: the table on screen
   * stays live, and `cancelExport` is heard, on which the export rejects with code 'stopped'.
   */
  exportTables(request: ExportRequest, onProgress: (progress: ExportProgress) => void): Promise<ExportedFile> {
    const turn = ++exportTurn;
    return exportTables(opened().id, request, async (progress) => {
      onProgress(progress);
      await afterWaitingMessages();
      if (turn !== exportTurn) throw new WorkStopped();
    });
  },

  /** Stops the export under way, if there is one. */
  cancelExport(): void {
    exportTurn++;
  },
};

export type AccessWorkerApi = typeof api;

expose(api);

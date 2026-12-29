import type { AccessCell, DatabaseInfo, ExportProgress, ExportedFile, OpenProgress } from '@odt/access';
import { errorCode, saveBlob, wrap } from '@odt/app-kit';
import type { Remote } from '@odt/app-kit';
import { batch, signal } from '@preact/signals';
import { setToolStage, startWorker, unreadable } from '../../ui';
import { lateFocus, type MayFocus } from '../../ui/late-focus';
import type { OfferedFile, Problem } from '../../ui';
import type { AccessWorkerApi } from './access.worker';
import workerUrl from './access.worker?worker&url';
import type { ExportFormat, ExportPlan, ExportScope } from './export-plan';
import { exportProblem, openProblem } from './problems';
import { PAGE_ROWS, RowPages } from './row-pages';

/**
 * About how many cells of the table on screen the page keeps, whatever its shape: fifty thousand
 * rows of a table of five columns, a few thousand of one that has ninety.
 */
const CELLS_KEPT = 250_000;

/** The file a database came from, as the screen names it. The page never reads the file itself. */
export interface SourceFile {
  name: string;
  size: number;
}

/** What the place where the tool stands is showing. */
export type Stage =
  /** The drop panel, with the reason when the last file did not open. */
  | { kind: 'empty'; problem?: Problem }
  | { kind: 'opening'; file: SourceFile; phase: OpenProgress['phase']; done: number; total: number }
  /** The database has a password. `checking` while one that was typed is being tried. */
  | { kind: 'password'; file: File; leftOut: number; wrong: boolean; checking: boolean; mayFocus: MayFocus }
  /** The workspace. `leftOut` counts the other files that came with this one and were not opened. */
  | { kind: 'open'; file: SourceFile; database: DatabaseInfo; leftOut: number; mayFocus: MayFocus };

export type ExportState =
  | { kind: 'idle' }
  | { kind: 'running'; plan: ExportPlan; progress: ExportProgress | undefined }
  /** The file was downloaded, and is kept so that it can be downloaded again. */
  | { kind: 'done'; plan: ExportPlan; file: ExportedFile }
  | { kind: 'failed'; plan: ExportPlan; problem: Problem };

export type AccessStore = ReturnType<typeof createAccessStore>;

/**
 * The state of one Access to Excel screen, and the worker that holds its database. The worker is
 * started once, when the screen mounts, and serves every database opened after that: starting
 * another would mean fetching its script again, which fails once the visitor has gone offline to
 * check that nothing is uploaded.
 */
export function createAccessStore() {
  const stage = signal<Stage>({ kind: 'empty' });
  /** The name of the table on screen: any entry of the list, linked and unreadable tables included. */
  const selected = signal<string | undefined>(undefined);
  /** Goes up whenever rows of the table on screen arrive or fail. */
  const rowsChanged = signal(0);
  const scope = signal<ExportScope>('current');
  const format = signal<ExportFormat>('xlsx');
  /** The tables ticked for an export of chosen tables. */
  const chosen = signal<ReadonlySet<string>>(new Set());
  const exporting = signal<ExportState>({ kind: 'idle' });

  let engine: Remote<AccessWorkerApi> | undefined;
  let pages: RowPages<AccessCell[]> | undefined;
  /** Counts the files opened and let go, so that what a slower, earlier one reports is ignored. */
  let openTurn = 0;
  let exportTurn = 0;

  const connect = (): Remote<AccessWorkerApi> => (engine ??= wrap<AccessWorkerApi>(startWorker(workerUrl)));

  /** A worker that died takes its database with it. The next file gets a new one. */
  const noteIfLost = (error: unknown): void => {
    if (errorCode(error) === 'worker-crashed') engine = undefined;
  };

  const showTable = (name: string | undefined): void => {
    const database = stage.value.kind === 'open' ? stage.value.database : undefined;
    const table = database?.tables.find((candidate) => candidate.name === name);
    const turn = openTurn;
    pages =
      table === undefined
        ? undefined
        : new RowPages({
            rowCount: table.rowCount,
            keep: Math.floor(CELLS_KEPT / (PAGE_ROWS * table.columns.length)),
            fetch: (offset, limit) =>
              connect()
                .rows(table.name, offset, limit)
                .catch((error: unknown) => {
                  noteIfLost(error);
                  throw error;
                }),
            changed: () => {
              // Rows of a table that is no longer on screen change nothing.
              if (turn === openTurn && selected.value === table.name) rowsChanged.value++;
            },
          });
    batch(() => {
      selected.value = name;
      rowsChanged.value++;
    });
  };

  const resetWorkspace = (): void => {
    exportTurn++;
    pages = undefined;
    batch(() => {
      selected.value = undefined;
      scope.value = 'current';
      chosen.value = new Set();
      exporting.value = { kind: 'idle' };
    });
  };

  const open = async (file: File, leftOut: number, password?: string): Promise<void> => {
    const turn = ++openTurn;
    const mayFocus = lateFocus();
    const source: SourceFile = { name: file.name, size: file.size };
    const opening = (progress: OpenProgress): Stage => ({ kind: 'opening', file: source, ...progress });

    if (password === undefined) {
      const start = (): void => {
        resetWorkspace();
        stage.value = opening({ phase: 'reading', done: 0, total: file.size });
      };
      // Leaving a workspace hands the page back to its heading and the panel.
      if (stage.value.kind === 'open') await setToolStage('empty', start);
      else start();
      // Another file may have been added while the page changed over: it is the one to open.
      if (turn !== openTurn) return;
    } else {
      stage.value = { kind: 'password', file, leftOut, wrong: false, checking: true, mayFocus };
    }

    try {
      const database = await connect().open(file, password, (progress) => {
        if (turn === openTurn) stage.value = opening(progress);
      });
      if (turn !== openTurn) return;
      const show = (): void => {
        stage.value = { kind: 'open', file: source, database, leftOut, mayFocus };
        // The first table opens by itself; a database with none to read shows what it does name.
        showTable(database.tables[0]?.name ?? database.linkedTables[0]?.name ?? database.unreadableTables[0]);
      };
      await setToolStage('working', show, () => turn === openTurn);
    } catch (error) {
      noteIfLost(error);
      if (turn !== openTurn) return;
      const code = errorCode(error);
      if (code === 'password-required' || code === 'wrong-password') {
        stage.value = { kind: 'password', file, leftOut, wrong: code === 'wrong-password', checking: false, mayFocus };
      } else {
        stage.value = { kind: 'empty', problem: openProblem(error, source) };
      }
    }
  };

  return {
    stage,
    selected,
    rowsChanged,
    scope,
    format,
    chosen,
    exporting,

    /** Starts the worker, so that its code is in memory before the first file arrives. Call it once the screen has mounted. */
    start(): void {
      connect();
    },

    /** Stops the worker for good. Call it when the screen is taken down. */
    dispose(): void {
      openTurn++;
      exportTurn++;
      engine?.terminate();
      engine = undefined;
    },

    /**
     * Takes what the visitor dropped or picked. One database opens at a time: the first file with
     * an Access name, or failing that the first file, since a database under another name still opens.
     */
    takeFiles(files: readonly OfferedFile[], unreadablePaths: readonly string[]): void {
      const offered = files.find((candidate) => candidate.accepted) ?? files[0];
      if (offered !== undefined) {
        void open(offered.file, files.length - 1);
      } else if (unreadablePaths.length > 0 && stage.value.kind === 'empty') {
        stage.value = { kind: 'empty', problem: unreadable(unreadablePaths) };
      }
    },

    /** Opens `file` in place of the database on screen. */
    openFile(file: File): void {
      void open(file, 0);
    },

    /** Tries a password on the database that asked for one. */
    tryPassword(password: string): void {
      if (stage.value.kind === 'password') void open(stage.value.file, stage.value.leftOut, password);
    },

    /** Gives up on the file that is being read, and shows the drop panel again. */
    giveUp(): void {
      openTurn++;
      stage.value = { kind: 'empty' };
      // Nothing to wait for: the worker stops reading the file at its next block.
      void engine?.close().catch(noteIfLost);
    },

    showTable,

    /** The row at `index` of the table on screen, or undefined while it is not here. */
    row(index: number): AccessCell[] | undefined {
      return pages?.row(index);
    },

    /** Whether the row at `index` is one that could not be read. */
    rowFailed(index: number): boolean {
      return pages?.hasFailed(index) ?? false;
    },

    /** Whether any rows of the table on screen could not be fetched. */
    someRowsFailed(): boolean {
      return pages?.anyFailed ?? false;
    },

    /** Says which rows of the table on screen are in view, so that they are fetched. */
    showRows(start: number, end: number): void {
      pages?.show(start, end);
    },

    /** Ticks or unticks a table for an export of chosen tables. */
    choose(table: string, ticked: boolean): void {
      const next = new Set(chosen.value);
      if (ticked) next.add(table);
      else next.delete(table);
      chosen.value = next;
    },

    /** Runs an export and downloads the file when it is ready. */
    async runExport(plan: ExportPlan): Promise<void> {
      const turn = ++exportTurn;
      exporting.value = { kind: 'running', plan, progress: undefined };
      try {
        const file = await connect().exportTables(plan.request, (progress) => {
          if (turn === exportTurn) exporting.value = { kind: 'running', plan, progress };
        });
        if (turn !== exportTurn) return;
        saveBlob(file.blob, plan.fileName);
        exporting.value = { kind: 'done', plan, file };
      } catch (error) {
        noteIfLost(error);
        if (turn === exportTurn) exporting.value = { kind: 'failed', plan, problem: exportProblem(error) };
      }
    },

    /** Stops the export under way. Nothing is downloaded. */
    cancelExport(): void {
      exportTurn++;
      exporting.value = { kind: 'idle' };
      void engine?.cancelExport().catch(noteIfLost);
    },

    /** Downloads the last export again. */
    downloadAgain(): void {
      if (exporting.value.kind === 'done') saveBlob(exporting.value.file.blob, exporting.value.plan.fileName);
    },
  };
}

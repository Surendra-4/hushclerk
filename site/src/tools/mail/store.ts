import { errorCode, neverStarted, saveBlob, wrap } from '@odt/app-kit';
import type { Remote } from '@odt/app-kit';
import type { AttachmentInfo, MailFolder, MailMessage, MailSummary } from '@odt/mail/model';
import { batch, signal } from '@preact/signals';
import { counted, NOT_STARTED, setToolStage, startWorker } from '../../ui';
import { lateFocus, type MayFocus } from '../../ui/late-focus';
import type { OfferedFile, Problem } from '../../ui';
import { downloadName } from './download-name';
import type { MailKind, OpenStep, SkippedFile, SourceFile } from './engine/open-files';
import { exportOrder, scopeAfterTicking } from './export-plan';
import type { ExportChoice, ExportFormat, ExportScope } from './export-plan';
import type { MailWorkerApi, OpenedMail } from './mail.worker';
import workerUrl from './mail.worker?worker&url';
import { RowPages } from './row-pages';
import type { Search } from './search';
import { exportFileName, exportProblem, messageProblem, openProblem } from './words';

/** What was opened, as the screen names it. The page never reads the files themselves. */
export interface SourceInfo {
  /** The file's name, or "3 files" for several. */
  name: string;
  /** Bytes, all files together. */
  size: number;
}

/** What the place where the tool stands is showing. */
export type Stage =
  /** The drop panel, with the reason when what was added last did not open. */
  | { kind: 'empty'; problem?: Problem; leftOut: readonly SkippedFile[] }
  | { kind: 'opening'; source: SourceInfo; step: OpenStep | null }
  /** The inbox. `leftOut` are files that came with the ones that opened and could not be read. */
  | { kind: 'open'; source: SourceInfo; mail: OpenedMail; leftOut: readonly SkippedFile[]; mayFocus: MayFocus };

/** The message in the reading pane. */
export type Reading =
  | { kind: 'none' }
  | { kind: 'loading'; summary: MailSummary }
  | { kind: 'shown'; message: MailMessage; mayFocus: MayFocus }
  | { kind: 'failed'; summary: MailSummary; problem: Problem };

export type ExportState =
  | { kind: 'idle' }
  | { kind: 'running'; format: ExportFormat; done: number; total: number; failed: number }
  /**
   * The ZIP was downloaded, and is kept so that it can be downloaded again. `of` is how many messages
   * there were, where a free export took the first of them; null where it took them all.
   */
  | { kind: 'done'; format: ExportFormat; file: Blob; fileName: string; of: number | null; exported: number; failed: number }
  | { kind: 'failed'; problem: Problem };

export type MailStore = ReturnType<typeof createMailStore>;

/** The extension-based code for a file a page does not take, for the list of files left out. */
const WRONG_TYPE: Record<MailKind, string> = { olm: 'not-olm', mbox: 'not-mbox', messages: 'wrong-type' };

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The folder a newly opened mailbox starts on: its inbox when it has one with mail, else the first folder that has any. */
function startFolder(folders: readonly MailFolder[]): string | null {
  const withMail = folders.filter((folder) => folder.messageCount > 0);
  const inbox = withMail.find((folder) => folder.name.toLowerCase() === 'inbox');
  return (inbox ?? withMail[0] ?? folders[0])?.id ?? null;
}

/**
 * Runs `work` once the browser has nothing more pressing to do, and within a fraction of a second
 * either way: a visitor who waits for the page to finish loading and then goes offline must find
 * that the work has started by then.
 */
function whenIdle(work: () => void): void {
  if ('requestIdleCallback' in globalThis) requestIdleCallback(work, { timeout: 300 });
  else setTimeout(work, 100);
}

/**
 * The state of one mail screen, and the worker that holds its mailbox. The worker is started
 * once, when the screen mounts, and serves every file opened after that: starting another would
 * mean fetching its script again, which fails once the visitor has gone offline to check that
 * nothing is uploaded.
 */
export function createMailStore(kind: MailKind, startFormat: ExportFormat = kind === 'messages' ? 'pdf' : 'eml') {
  const flatByDefault = kind === 'messages';
  const stage = signal<Stage>({ kind: 'empty', leftOut: [] });
  /** The folder on screen. */
  const folderId = signal<string | null>(null);
  /** The filter as typed. */
  const query = signal('');
  const search = signal<Search>({ kind: 'off' });
  /** Goes up whenever rows of the list on screen arrive or fail. */
  const rowsChanged = signal(0);
  /** The row the list has selected, counted from 0 in the list as filtered. */
  const selected = signal<number | null>(null);
  const reading = signal<Reading>({ kind: 'none' });
  /** Goes up whenever a message is ticked or unticked. */
  const ticksChanged = signal(0);
  /** How far "Tick all" has read the folder, while it does. */
  const selecting = signal<{ done: number; total: number } | null>(null);
  const scope = signal<ExportScope>(flatByDefault ? 'mailbox' : 'folder');
  const format = signal<ExportFormat>(startFormat);
  const attachments = signal(true);
  const index = signal(true);
  const exporting = signal<ExportState>({ kind: 'idle' });

  /** The ticked messages by id, in the order they were ticked. */
  const ticked = new Set<string>();
  let engine: Remote<MailWorkerApi> | undefined;
  let pages: RowPages<MailSummary> | undefined;
  /** Each counts one kind of work started and let go, so that what a slower, earlier one reports is ignored. */
  let openTurn = 0;
  let viewTurn = 0;
  let readTurn = 0;
  let selectTurn = 0;
  let exportTurn = 0;

  const connect = (): Remote<MailWorkerApi> => (engine ??= wrap<MailWorkerApi>(startWorker(workerUrl)));

  const folderOnScreen = (): MailFolder | undefined => {
    const current = stage.value;
    return current.kind === 'open' ? current.mail.folders.find((folder) => folder.id === folderId.value) : undefined;
  };

  const resetWorkspace = (): void => {
    viewTurn++;
    readTurn++;
    selectTurn++;
    exportTurn++;
    pages = undefined;
    ticked.clear();
    batch(() => {
      folderId.value = null;
      query.value = '';
      search.value = { kind: 'off' };
      selected.value = null;
      reading.value = { kind: 'none' };
      selecting.value = null;
      exporting.value = { kind: 'idle' };
      ticksChanged.value++;
      rowsChanged.value++;
    });
  };

  /** A worker that died takes its mailbox with it: the screen goes back to the drop panel and says so. */
  const noteIfLost = (error: unknown): void => {
    if (errorCode(error) !== 'worker-crashed' || engine === undefined) return;
    engine = undefined;
    const current = stage.value;
    if (current.kind === 'empty') return;
    openTurn++;
    const lost = (): void => {
      resetWorkspace();
      const problem = neverStarted(error) ? NOT_STARTED : openProblem(kind, 'worker-crashed', current.source.name);
      stage.value = { kind: 'empty', problem, leftOut: [] };
    };
    if (current.kind === 'open') void setToolStage('empty', lost);
    else lost();
  };

  /** Puts a list of rows on screen: the folder's own, or those a search found. */
  const showRows = (id: string, needle: string): void => {
    const turn = viewTurn;
    pages = new RowPages<MailSummary>(
      (offset, limit) =>
        (needle === '' ? connect().list(id, offset, limit) : connect().matches(id, needle, offset, limit)).catch(
          (error: unknown) => {
            noteIfLost(error);
            throw error;
          },
        ),
      () => {
        if (turn === viewTurn) rowsChanged.value++;
      },
    );
    batch(() => {
      selected.value = null;
      rowsChanged.value++;
    });
  };

  const showFolder = (id: string): void => {
    viewTurn++;
    void engine?.stopSearch().catch(noteIfLost);
    batch(() => {
      folderId.value = id;
      query.value = '';
      search.value = { kind: 'off' };
      reading.value = { kind: 'none' };
      showRows(id, '');
    });
    readTurn++;
  };

  const find = async (text: string): Promise<void> => {
    const id = folderId.value;
    const folder = folderOnScreen();
    if (id === null || folder === undefined) return;
    const turn = ++viewTurn;
    const needle = text.trim();
    query.value = text;
    if (needle === '') {
      void engine?.stopSearch().catch(noteIfLost);
      search.value = { kind: 'off' };
      showRows(id, '');
      return;
    }
    pages = undefined;
    batch(() => {
      // A search that follows another keeps its count on screen until the new one is known.
      if (search.value.kind !== 'found') search.value = { kind: 'reading', done: 0, total: folder.messageCount };
      rowsChanged.value++;
    });
    try {
      const count = await connect().search(id, needle, (done, total) => {
        if (turn === viewTurn) search.value = { kind: 'reading', done, total };
      });
      if (turn !== viewTurn) return;
      batch(() => {
        search.value = { kind: 'found', count };
        showRows(id, needle);
      });
    } catch (error) {
      noteIfLost(error);
      if (turn !== viewTurn) return;
      if (errorCode(error) === 'stopped') {
        // The reading was stopped under the search: the filter goes with it.
        query.value = '';
        search.value = { kind: 'off' };
        showRows(id, '');
      } else {
        search.value = { kind: 'failed' };
      }
    }
  };

  const read = async (summary: MailSummary): Promise<void> => {
    const turn = ++readTurn;
    const mayFocus = lateFocus();
    reading.value = { kind: 'loading', summary };
    try {
      const message = await connect().message(summary.id);
      if (turn === readTurn) reading.value = { kind: 'shown', message, mayFocus };
    } catch (error) {
      noteIfLost(error);
      if (turn === readTurn) reading.value = { kind: 'failed', summary, problem: messageProblem(errorCode(error)) };
    }
  };

  /** What a set of files is called on screen, and how large it is. */
  const sourceOf = (files: readonly SourceFile[]): SourceInfo => ({
    name: files.length === 1 ? fileName(files[0].path) : counted(files.length, 'file', 'files'),
    size: files.reduce((sum, { file }) => sum + file.size, 0),
  });

  const open = async (files: SourceFile[], leftOut: SkippedFile[]): Promise<void> => {
    const turn = ++openTurn;
    const mayFocus = lateFocus();
    const source = sourceOf(files);
    const begin = (): void => {
      resetWorkspace();
      stage.value = { kind: 'opening', source, step: null };
    };
    // Leaving a workspace hands the page back to its heading and the panel.
    if (stage.value.kind === 'open') await setToolStage('empty', begin);
    else begin();

    try {
      const result = await connect().open(kind, files, (step) => {
        if (turn === openTurn) stage.value = { kind: 'opening', source, step };
      });
      if (turn !== openTurn) return;
      const skipped = [...leftOut, ...result.skipped];
      const mail = result.opened;
      if (mail === null) {
        // The first file that did not open says why in full; any others are listed with theirs.
        const [first, ...others] = skipped;
        const name = first === undefined ? source.name : fileName(first.path);
        stage.value = { kind: 'empty', problem: openProblem(kind, first?.code, name), leftOut: others };
        return;
      }
      // The bar names what is open: the files that were read, not the ones that were turned down.
      const turnedDown = new Set(result.skipped.map((file) => file.path));
      const opened = sourceOf(files.filter((file) => !turnedDown.has(file.path)));
      const show = (): void => {
        stage.value = { kind: 'open', source: opened, mail, leftOut: skipped, mayFocus };
        scope.value = restingScope();
        const start = startFolder(mail.folders);
        if (start !== null) showFolder(start);
      };
      await setToolStage('working', show, () => turn === openTurn);
    } catch (error) {
      noteIfLost(error);
      if (turn !== openTurn || errorCode(error) === 'stopped') return;
      stage.value = { kind: 'empty', problem: openProblem(kind, errorCode(error), source.name), leftOut: [] };
    }
  };

  /** The bytes of one attachment. */
  const attachment = (messageId: string, attachmentId: string): Promise<Blob> =>
    connect()
      .attachment(messageId, attachmentId)
      .catch((error: unknown) => {
        noteIfLost(error);
        throw error;
      });

  /** An export that has ended makes way as soon as something about the next one is chosen. */
  const settle = (): void => {
    if (exporting.value.kind === 'done' || exporting.value.kind === 'failed') exporting.value = { kind: 'idle' };
  };

  /** What an export takes while nothing is ticked: the folder on screen, or everything where there is one list. */
  const restingScope = (): ExportScope => {
    const current = stage.value;
    return current.kind === 'open' && current.mail.folders.length > 1 ? 'folder' : 'mailbox';
  };

  /** Changes which messages are ticked, and lets the export follow the ticks. */
  const retick = (change: () => void): void => {
    const before = ticked.size;
    change();
    batch(() => {
      scope.value = scopeAfterTicking(scope.value, { before, after: ticked.size }, restingScope());
      ticksChanged.value++;
      settle();
    });
  };

  return {
    kind,
    stage,
    folderId,
    query,
    search,
    rowsChanged,
    selected,
    reading,
    ticksChanged,
    selecting,
    scope,
    format,
    attachments,
    index,
    exporting,

    /**
     * Starts the worker, so that its code is in memory before the first file arrives, and fetches
     * in the background what a PDF export will need. Call it once the screen has mounted.
     */
    start(): void {
      connect();
      // A PDF export says so itself if the fonts did not arrive; nothing else depends on them.
      whenIdle(() => void connect().prepare().catch(noteIfLost));
    },

    /** Stops the worker for good. Call it when the screen is taken down. */
    dispose(): void {
      openTurn++;
      resetWorkspace();
      engine?.terminate();
      engine = undefined;
    },

    /**
     * Takes what the visitor dropped or picked and opens it in place of what is on screen. The
     * message page takes the files whose names say they are messages; the others take a file by
     * its name when there is one, and try whatever was added when there is not.
     */
    takeFiles(files: readonly OfferedFile[], unreadablePaths: readonly string[]): void {
      const leftOut: SkippedFile[] = unreadablePaths.map((path) => ({ path, code: 'unreadable' }));
      const named = files.filter((file) => file.accepted);
      const taken = kind === 'messages' || named.length > 0 ? named : files;
      for (const file of files) {
        if (!taken.includes(file)) leftOut.push({ path: file.path, code: WRONG_TYPE[kind] });
      }
      if (taken.length > 0) {
        void open(
          taken.map(({ path, file }) => ({ path, file })),
          leftOut,
        );
      } else if (leftOut.length > 0 && stage.value.kind === 'empty') {
        const [first, ...others] = leftOut;
        stage.value = { kind: 'empty', problem: openProblem(kind, first.code, fileName(first.path)), leftOut: others };
      }
    },

    /** Gives up on the files that are being opened and shows the drop panel again. */
    giveUp(): void {
      openTurn++;
      stage.value = { kind: 'empty', leftOut: [] };
      // Nothing to wait for: the worker stops reading at its next step.
      void engine?.close().catch(noteIfLost);
    },

    showFolder,

    /** Filters the list on screen to the messages whose sender or subject contains `text`. Blank shows them all. */
    find(text: string): void {
      void find(text);
    },

    /** How many rows the list on screen has: the folder's messages, or those the filter found. */
    rowCount(): number {
      const state = search.value;
      if (state.kind === 'found') return state.count;
      return state.kind === 'off' ? (folderOnScreen()?.messageCount ?? 0) : 0;
    },

    /** The row at `index` of the list on screen, or undefined while it is not here. */
    row(index: number): MailSummary | undefined {
      return pages?.row(index);
    },

    /** Whether the row at `index` is one that could not be fetched. */
    rowFailed(index: number): boolean {
      return pages?.hasFailed(index) ?? false;
    },

    /** Says which rows of the list are in view, so that they are fetched. */
    showRange(start: number, end: number): void {
      pages?.show(start, end);
    },

    /** Marks a row of the list without opening it, as the arrow keys do. */
    select(row: number): void {
      selected.value = row;
    },

    /** Opens the message of a row in the reading pane. A row that has not arrived yet is only marked. */
    openRow(row: number): void {
      selected.value = row;
      const summary = pages?.row(row);
      if (summary !== undefined) void read(summary);
    },

    /** Empties the reading pane, which on a narrow screen brings the list back. */
    closeMessage(): void {
      readTurn++;
      reading.value = { kind: 'none' };
    },

    attachment,

    /** Downloads one attachment under its own name, made safe. Rejects when it cannot be read. */
    async saveAttachment(message: MailMessage, info: AttachmentInfo): Promise<void> {
      const data = await attachment(message.id, info.id);
      // The type a sender gave must not decide what the browser does with the address of the
      // download: as plain bytes it can only be saved.
      saveBlob(new Blob([data], { type: 'application/octet-stream' }), downloadName(info.fileName, info.contentType));
    },

    isTicked(id: string): boolean {
      return ticked.has(id);
    },

    tickedCount(): number {
      return ticked.size;
    },

    /** Ticks or unticks one message for export. */
    tick(id: string, on: boolean): void {
      retick(() => {
        if (on) ticked.add(id);
        else ticked.delete(id);
      });
    },

    /**
     * Ticks every message of the list on screen: the folder, or what the filter found. The worker
     * has to read the folder through for their ids unless a filter already made it, so this can
     * take a while and reports how far it is.
     */
    async tickAll(): Promise<void> {
      const id = folderId.value;
      const folder = folderOnScreen();
      if (id === null || folder === undefined) return;
      const turn = ++selectTurn;
      selecting.value = { done: 0, total: folder.messageCount };
      try {
        const ids = await connect().ids(id, query.value.trim(), (done, total) => {
          if (turn === selectTurn) selecting.value = { done, total };
        });
        if (turn !== selectTurn) return;
        batch(() => {
          selecting.value = null;
          retick(() => {
            for (const found of ids) ticked.add(found);
          });
        });
      } catch (error) {
        noteIfLost(error);
        if (turn === selectTurn) selecting.value = null;
      }
    },

    /** Stops a "Tick all" that is still reading the folder. Nothing is ticked. */
    stopTicking(): void {
      selectTurn++;
      selecting.value = null;
      void engine?.stopSearch().catch(noteIfLost);
    },

    untickAll(): void {
      retick(() => ticked.clear());
    },

    /** Changes what the next export takes or writes. */
    choose(change: Partial<ExportChoice>): void {
      batch(() => {
        if (change.scope !== undefined) scope.value = change.scope;
        if (change.format !== undefined) format.value = change.format;
        if (change.attachments !== undefined) attachments.value = change.attachments;
        if (change.index !== undefined) index.value = change.index;
        settle();
      });
    },

    /**
     * Runs the export that is chosen and downloads the ZIP when it is ready. `part` makes it stop
     * after the first messages of so many: the part of a large export that is free. Null takes them all.
     */
    async runExport(part: { first: number; of: number } | null): Promise<void> {
      const current = stage.value;
      if (current.kind !== 'open') return;
      const turn = ++exportTurn;
      const chosen: ExportChoice = {
        scope: scope.value,
        format: format.value,
        attachments: attachments.value,
        index: index.value,
      };
      const order = exportOrder(
        chosen,
        { folderId: folderId.value, ticked: [...ticked] },
        { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', limit: part?.first ?? null },
      );
      exporting.value = { kind: 'running', format: chosen.format, done: 0, total: 0, failed: 0 };
      try {
        const outcome = await connect().exportMail(order, (done, total, failed) => {
          if (turn === exportTurn) exporting.value = { kind: 'running', format: chosen.format, done, total, failed };
        });
        if (turn !== exportTurn) return;
        const name = exportFileName(current.source.name, chosen.format);
        saveBlob(outcome.file, name);
        exporting.value = { kind: 'done', format: chosen.format, fileName: name, of: part?.of ?? null, ...outcome };
      } catch (error) {
        noteIfLost(error);
        if (turn !== exportTurn) return;
        const code = errorCode(error);
        exporting.value = code === 'stopped' ? { kind: 'idle' } : { kind: 'failed', problem: exportProblem(code) };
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
      const state = exporting.value;
      if (state.kind === 'done') saveBlob(state.file, state.fileName);
    },
  };
}

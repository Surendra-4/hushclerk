/**
 * The state of the Schedule Viewer screen, and its one worker. The schedule itself stays in the
 * worker; what is kept here is what the screen shows of it: the summary of the open file, how many
 * rows the view has, the rows near the ones in view, and the visitor's choices.
 */
import { errorCode, saveBlob, wrap } from '@odt/app-kit';
import type { Remote } from '@odt/app-kit';
import type { ActivityStatus, XerEncoding } from '@odt/xer';
import { batch, computed, signal } from '@preact/signals';
import type { OfferedFile } from '../../ui/intake';
import { unreadable } from '../../ui/problem';
import type { Problem } from '../../ui/problem';
import { startWorker } from '../../ui/start-worker';
import { lateFocus, type MayFocus } from '../../ui/late-focus';
import { setToolStage } from '../../ui/tool-stage';
import { exportFileName } from './file-names';
import { compareProblem, exportProblem, lostProblem, openProblem } from './problems';
import type { OpenProblem } from './problems';
import type {
  ActivityRow,
  BandRow,
  ChainLink,
  ChangeRow,
  ComparisonSummary,
  Filter,
  OpenOptions,
  ProjectSummary,
  Row,
  ScheduleSummary,
  ViewRequest,
  ViewUpdate,
} from './protocol';
import { BLOCK_SIZE, blockRange, createRowCache } from './row-cache';
import type { RowRange } from './row-cache';
import type { Session } from './session';
import { exportSummary } from './words';
import workerUrl from './xer.worker?worker&url';

/** How long the search waits for the next key before it filters. */
const SEARCH_DELAY = 120;

/** A schedule file that is open, and how it was read. */
export interface OpenSchedule {
  file: File;
  options: OpenOptions;
  schedule: ScheduleSummary;
}

/** Why a file did not open. */
export interface OpenFailure {
  problem: OpenProblem;
  /** The file and how it was read, so that it can be tried another way; null when the browser could not read it at all. */
  attempt: { file: File; options: OpenOptions } | null;
}

/** What the place where the tool stands is showing. */
export type Stage =
  /** The drop panel, with the reason when the last file did not open. */
  | { kind: 'empty'; failure?: OpenFailure }
  | { kind: 'opening'; fileName: string; size: number }
  /** The workspace. */
  | { kind: 'open' };

/** The controls that need a plan. Each has a place of its own where the unlock panel appears once it is used without one. */
export type PaidControl = 'mark-critical' | 'critical-only' | 'driving-chain' | 'compare' | 'export';

export type ComparisonState =
  | { kind: 'none'; failure?: Problem }
  | { kind: 'reading'; fileName: string }
  | {
      kind: 'done';
      summary: ComparisonSummary;
      /** The file each version came from. */
      earlierName: string;
      laterName: string;
      /** True when the file that was added turned out to be the later version and took the open one's place. */
      swapped: boolean;
    };

export type ExportFormat = 'xlsx' | 'pdf';

/** The sheet a PDF is laid out for. It is always on its side. */
export type PaperSize = 'a4' | 'a3';

export type ExportState =
  | { kind: 'idle' }
  | { kind: 'running' }
  /** The file was downloaded, and is kept so that it can be downloaded again. `holds` says what is in it. */
  | { kind: 'done'; fileName: string; file: Blob; holds: string }
  | { kind: 'failed'; problem: Problem };

/** The driving chain of one activity. */
export interface Chain {
  target: { activityId: string; name: string };
  links: ChainLink[];
}

/** What the table and chart let the rest of the screen ask of them. */
export interface ViewHandle {
  scrollToTop(): void;
  /** Scrolls so that a row is in view. */
  showRow(row: number): void;
  /** Scrolls the chart sideways so that the bar of a row is in view. */
  showBar(row: number): void;
  /** Makes a day `factor` times as wide, about the middle of the chart. */
  zoomBy(factor: number): void;
  /** Shows the whole project in the width of the chart. */
  fit(): void;
}

export const stage = signal<Stage>({ kind: 'empty' });
export const opened = signal<OpenSchedule | null>(null);
/** Whether the schedule may still be given the focus once the file that was asked for last is on show. */
export let mayFocusSchedule: MayFocus = () => false;
/** The project on show. */
export const project = signal<ProjectSummary | null>(null);
/** The name of a file that is being read to take the open one's place. */
export const replacing = signal<string | null>(null);
/** Why the last file meant to take the open one's place did not open. */
export const replaceFailure = signal<OpenFailure | null>(null);
/** Set when the worker has died and taken the schedule with it. */
export const lost = signal<Problem | null>(null);

/** The length of the view, and the name its rows are asked for by. */
export const view = signal({ viewId: 0, rowCount: 0, matchCount: 0 });
/** Goes up whenever rows of the view arrive. */
export const rowsArrived = signal(0);
export const selectedRow = signal<number | null>(null);

export const search = signal('');
export const statuses = signal<readonly ActivityStatus[]>([]);
export const criticalOnly = signal(false);
/** Whether critical activities are marked in the table and the chart. */
export const markCritical = signal(false);
export const chain = signal<Chain | null>(null);

export const comparison = signal<ComparisonState>({ kind: 'none' });
/** Goes up whenever rows of the table of changes arrive. */
export const changesArrived = signal(0);

export const exportFormat = signal<ExportFormat>('xlsx');
export const paperSize = signal<PaperSize>('a4');
export const exporting = signal<ExportState>({ kind: 'idle' });

/** The paid control the visitor last used without a licence. */
export const unlockAsked = signal<PaidControl | null>(null);

/** The chart's zoom: the width of a day now, and at which the whole project is in view. */
export const zoom = signal<{ pxPerDay: number; fit: number } | null>(null);

let engine: Remote<Session> | undefined;
let viewHandle: ViewHandle | null = null;
/** Counts the files opened, so that what a slower, earlier one reports is ignored. */
let openTurn = 0;
/** Counts the changes asked of the view, for the same reason. */
let viewTurn = 0;
/** Counts the files compared with. Apart from the view's own count: the schedule can be searched while a version is read. */
let compareTurn = 0;
let exportTurn = 0;
/** The rows the view last said it draws. */
let rowsInView: RowRange = { from: 0, to: BLOCK_SIZE };
let searchTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * The worker, started on first use. The screen asks for it as soon as it mounts, so that the
 * engine is in memory before the first file arrives: a visitor who then goes offline to check
 * that nothing is uploaded can still open a schedule.
 */
function connect(): Remote<Session> {
  return (engine ??= wrap<Session>(startWorker(workerUrl)));
}

/** Starts the worker ahead of the first file. */
export function startEngine(): void {
  connect();
}

/** How long the fonts may wait for the page to fall idle before they are fetched anyway. */
const PRELOAD_WITHIN = 2000;

/**
 * Fetches what a PDF export needs once the page has nothing better to do, for the same reason
 * the worker is started early: the export has to work after the visitor has gone offline.
 * Returns a function that calls it off, for a screen that goes away first.
 */
export function preloadExports(): () => void {
  // A failure here says nothing yet: the export itself asks again, and reports it then.
  const preload = (): void => void connect().preloadPdf().catch(() => undefined);
  if ('requestIdleCallback' in window) {
    const request = requestIdleCallback(preload, { timeout: PRELOAD_WITHIN });
    return () => cancelIdleCallback(request);
  }
  // Safari has no idle callback: a timer lets the page finish loading first.
  const timer = setTimeout(preload, PRELOAD_WITHIN);
  return () => clearTimeout(timer);
}

/** A worker that died takes the schedule with it. Says so, and lets the next file start another. */
function noteIfLost(error: unknown): void {
  if (errorCode(error) !== 'worker-crashed') return;
  engine = undefined;
  if (stage.value.kind === 'open') lost.value = lostProblem();
}

const rowCache = createRowCache<Row>(
  async (from, to) => {
    try {
      return await connect().rows(view.peek().viewId, from, to);
    } catch (error) {
      noteIfLost(error);
      return null;
    }
  },
  () => {
    rowsArrived.value++;
  },
);

const changeCache = createRowCache<ChangeRow>(
  async (from, to) => {
    try {
      return await connect().changes(from, to);
    } catch (error) {
      noteIfLost(error);
      return null;
    }
  },
  () => {
    changesArrived.value++;
  },
);

/** The row at an index of the view, or undefined while it is being fetched. */
export function rowAt(index: number): Row | undefined {
  return rowCache.rowAt(index);
}

/**
 * Says which rows the view draws now, so that the missing ones are fetched, and `ahead` more
 * beyond each end of them.
 */
export function showRows(first: number, end: number, ahead: number): void {
  rowsInView = { from: first, to: end };
  rowCache.show(first - ahead, end + ahead);
}

/** The row at an index of the table of changes, or undefined while it is being fetched. */
export function changeAt(index: number): ChangeRow | undefined {
  return changeCache.rowAt(index);
}

export function showChanges(first: number, end: number): void {
  changeCache.show(first, end);
}

/** The selected row, once it has arrived. */
const selected = computed<Row | undefined>(() => {
  // Read for its own sake: the cache is not a signal, and this is what says that it has changed.
  void rowsArrived.value;
  return selectedRow.value === null ? undefined : rowCache.rowAt(selectedRow.value);
});

/** The selected activity; undefined when a band or nothing is selected. */
export const selectedActivity = computed<ActivityRow | undefined>(() =>
  selected.value?.kind === 'activity' ? selected.value : undefined,
);

/** Whether the table lists fewer activities than the project has. */
export const filtering = computed(
  () => search.value.trim() !== '' || statuses.value.length > 0 || criticalOnly.value,
);

/** Whether the rows on show are those a filter has left. It follows `filtering`, which is what was asked for, once they have come. */
export const filtered = signal(false);

export function attachView(handle: ViewHandle | null): void {
  viewHandle = handle;
}

/** Scrolls the chart sideways so that the bar of a row is in view. */
export function showBar(row: number): void {
  viewHandle?.showBar(row);
}

export function zoomBy(factor: number): void {
  viewHandle?.zoomBy(factor);
}

export function fitProject(): void {
  viewHandle?.fit();
}

function currentFilter(): Filter {
  return { search: search.value, statuses: [...statuses.value], criticalOnly: criticalOnly.value };
}

/** What goes with every request to change the view: the rows to send back, and the selection to follow. */
function viewRequest(fromTop: boolean): ViewRequest {
  return {
    rows: fromTop ? { from: 0, to: 2 * BLOCK_SIZE } : blockRange(rowsInView.from, rowsInView.to),
    keep: selected.peek()?.outlineIndex ?? null,
  };
}

function applyUpdate(update: ViewUpdate): void {
  rowCache.reset(update.rowCount, update.from, update.rows);
  batch(() => {
    view.value = { viewId: update.viewId, rowCount: update.rowCount, matchCount: update.matchCount };
    filtered.value = filtering.peek();
    selectedRow.value = update.keptRow < 0 ? null : update.keptRow;
    rowsArrived.value++;
  });
}

/**
 * Asks the worker to change the view and shows the result, unless another change was asked for
 * in the meantime. `fromTop` is for a change after which the old scroll position means nothing.
 */
async function changeView(change: (request: ViewRequest) => Promise<ViewUpdate>, fromTop: boolean): Promise<void> {
  const turn = ++viewTurn;
  try {
    const update = await change(viewRequest(fromTop));
    if (turn !== viewTurn) return;
    applyUpdate(update);
    if (fromTop) viewHandle?.scrollToTop();
  } catch (error) {
    noteIfLost(error);
  }
}

/** Puts the workspace back to how it is when a project has just been put on show. */
function resetWorkspace(): void {
  clearTimeout(searchTimer);
  viewTurn++;
  compareTurn++;
  exportTurn++;
  changeCache.reset(0, 0, []);
  search.value = '';
  statuses.value = [];
  criticalOnly.value = false;
  filtered.value = false;
  selectedRow.value = null;
  chain.value = null;
  comparison.value = { kind: 'none' };
  exporting.value = { kind: 'idle' };
  unlockAsked.value = null;
  lost.value = null;
}

/**
 * The project a file opens on: the one with the most activities, and the first of those in the
 * file. An export of several projects often begins with one that holds nothing but the others.
 */
function fullestProject(projects: readonly ProjectSummary[]): ProjectSummary {
  return projects.reduce((fullest, candidate) => (candidate.activityCount > fullest.activityCount ? candidate : fullest));
}

async function openFile(file: File, options: OpenOptions): Promise<void> {
  const turn = ++openTurn;
  mayFocusSchedule = lateFocus();
  const wasOpen = stage.value.kind === 'open';
  if (wasOpen) {
    batch(() => {
      replacing.value = file.name;
      replaceFailure.value = null;
    });
  } else {
    stage.value = { kind: 'opening', fileName: file.name, size: file.size };
  }

  try {
    const schedule = await connect().open(file, options);
    // Given up, or another file was added, while this one was read: nothing more is asked of it.
    if (turn !== openTurn) return;
    const first = fullestProject(schedule.projects);
    const update = await connect().showProject(first.uid, viewRequest(true).rows);
    if (turn !== openTurn) return;
    const show = (): void => {
      batch(() => {
        resetWorkspace();
        opened.value = { file, options, schedule };
        project.value = first;
        replacing.value = null;
        stage.value = { kind: 'open' };
        applyUpdate(update);
      });
    };
    if (wasOpen) {
      show();
      viewHandle?.scrollToTop();
    } else {
      await setToolStage('working', show, () => turn === openTurn);
    }
  } catch (error) {
    noteIfLost(error);
    if (turn !== openTurn) return;
    showFailure({ problem: openProblem(error, file), attempt: { file, options } });
  }
}

/** Gives up on the file that is being read and shows the drop panel again. */
export function giveUp(): void {
  openTurn++;
  stage.value = { kind: 'empty' };
  // The worker cannot stop a read that is under way, but takes nothing from it once it ends.
  void engine?.close().catch(noteIfLost);
}

/** Says why a file did not open: beside the open schedule when there is one, over the drop panel otherwise. */
function showFailure(failure: OpenFailure): void {
  if (stage.value.kind === 'open') {
    batch(() => {
      replacing.value = null;
      replaceFailure.value = failure;
    });
  } else {
    stage.value = { kind: 'empty', failure };
  }
}

/** The file to take from what the visitor added: the first that is named like a schedule, or else the first. */
function chosenFile(files: readonly OfferedFile[]): File | undefined {
  return (files.find((offered) => offered.accepted) ?? files[0])?.file;
}

/** Opens what the visitor added. The tool shows one schedule, so one file is taken. */
export function openFiles(files: readonly OfferedFile[], unreadablePaths: readonly string[]): void {
  const file = chosenFile(files);
  if (file !== undefined) void openFile(file, {});
  else if (unreadablePaths.length > 0) showFailure({ problem: unreadable(unreadablePaths), attempt: null });
}

/** Opens a file that is cut off before its end as far as it goes. */
export function openPartOf({ file, options }: { file: File; options: OpenOptions }): void {
  void openFile(file, { ...options, allowTruncated: true });
}

/** Reads the open file again with another encoding. */
export function chooseEncoding(encoding: XerEncoding): void {
  const current = opened.value;
  if (current !== null) void openFile(current.file, { ...current.options, encoding });
}

export function dismissReplaceFailure(): void {
  replaceFailure.value = null;
}

/** Puts another project of the open file on show. */
export async function chooseProject(uid: number): Promise<void> {
  const target = opened.value?.schedule.projects.find((candidate) => candidate.uid === uid);
  if (target === undefined) return;
  const turn = ++viewTurn;
  try {
    const update = await connect().showProject(uid, viewRequest(true).rows);
    if (turn !== viewTurn) return;
    batch(() => {
      resetWorkspace();
      project.value = target;
      applyUpdate(update);
    });
    viewHandle?.scrollToTop();
  } catch (error) {
    noteIfLost(error);
  }
}

export function select(row: number | null): void {
  selectedRow.value = row;
}

function filterNow(): void {
  clearTimeout(searchTimer);
  void changeView((request) => connect().setFilter(currentFilter(), request), true);
}

export function setSearch(text: string): void {
  search.value = text;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(filterNow, SEARCH_DELAY);
}

export function toggleStatus(status: ActivityStatus): void {
  const listed = statuses.value;
  statuses.value = listed.includes(status) ? listed.filter((other) => other !== status) : [...listed, status];
  filterNow();
}

export function setCriticalOnly(on: boolean): void {
  criticalOnly.value = on;
  filterNow();
}

export function clearFilter(): void {
  batch(() => {
    search.value = '';
    statuses.value = [];
    criticalOnly.value = false;
  });
  filterNow();
}

export function toggleBand(band: BandRow): void {
  void changeView((request) => connect().setCollapsed(band.outlineIndex, !band.collapsed, request), false);
}

export function setAllCollapsed(collapsed: boolean): void {
  void changeView((request) => connect().setAllCollapsed(collapsed, request), true);
}

/**
 * Selects the row at a position of the project's outline and brings it into view, opening the
 * bands above it; with `withBar`, its bar too. A filter that leaves the row out is cleared.
 */
export async function reveal(outlineIndex: number, withBar: boolean): Promise<void> {
  const turn = ++viewTurn;
  const around = rowsInView.to - rowsInView.from;
  try {
    let update = await connect().reveal(outlineIndex, around);
    if (update.keptRow < 0 && filtering.peek()) {
      clearTimeout(searchTimer);
      batch(() => {
        search.value = '';
        statuses.value = [];
        criticalOnly.value = false;
      });
      await connect().setFilter(currentFilter(), { rows: { from: 0, to: 0 }, keep: null });
      update = await connect().reveal(outlineIndex, around);
    }
    if (turn !== viewTurn) return;
    applyUpdate(update);
    if (update.keptRow < 0) return;
    viewHandle?.showRow(update.keptRow);
    if (withBar) viewHandle?.showBar(update.keptRow);
  } catch (error) {
    noteIfLost(error);
  }
}

export function setMarkCritical(on: boolean): void {
  markCritical.value = on;
}

/** Lists what drives the selected activity. */
export async function showChain(): Promise<void> {
  const target = selectedActivity.value;
  if (target === undefined) return;
  try {
    const links = await connect().drivingChain(target.uid);
    chain.value = { target: { activityId: target.activityId, name: target.name }, links };
  } catch (error) {
    noteIfLost(error);
  }
}

export function hideChain(): void {
  chain.value = null;
}

/** Compares the open schedule with what the visitor added: the other version of it. */
export async function compareFiles(files: readonly OfferedFile[], unreadablePaths: readonly string[]): Promise<void> {
  const current = opened.value;
  if (current === null) return;
  const file = chosenFile(files);
  if (file === undefined) {
    if (unreadablePaths.length > 0) comparison.value = { kind: 'none', failure: unreadable(unreadablePaths) };
    return;
  }

  const turn = ++compareTurn;
  comparison.value = { kind: 'reading', fileName: file.name };
  try {
    const outcome = await connect().compareWith(file, {}, viewRequest(false));
    if (turn !== compareTurn) return;
    const swapped = outcome.nowShowing !== null;
    changeCache.reset(outcome.summary.changeCount, 0, []);
    batch(() => {
      if (outcome.nowShowing !== null) {
        const { schedule, projectUid } = outcome.nowShowing;
        opened.value = { file, options: {}, schedule };
        project.value = schedule.projects.find((candidate) => candidate.uid === projectUid) ?? schedule.projects[0];
        chain.value = null;
      }
      comparison.value = {
        kind: 'done',
        summary: outcome.summary,
        earlierName: swapped ? current.file.name : file.name,
        laterName: swapped ? file.name : current.file.name,
        swapped,
      };
      exporting.value = { kind: 'idle' };
      changesArrived.value++;
      applyUpdate(outcome.view);
    });
  } catch (error) {
    noteIfLost(error);
    if (turn !== compareTurn) return;
    // Stopped by another file or project that is about to be on show: nothing went wrong with this one.
    comparison.value = errorCode(error) === 'stopped' ? { kind: 'none' } : { kind: 'none', failure: compareProblem(error, file) };
  }
}

export function clearComparison(): void {
  comparison.value = { kind: 'none' };
  changeCache.reset(0, 0, []);
  void changeView((request) => connect().clearComparison(request), false);
}

/** Writes the project on show as a file and downloads it. */
export async function exportSchedule(): Promise<void> {
  const current = opened.value;
  const shown = project.value;
  if (current === null || shown === null) return;
  const turn = ++exportTurn;
  const format = exportFormat.value;
  const paper = paperSize.value;
  const holds = exportSummary(shown.activityCount, format === 'pdf' ? { paper } : { comparing: comparison.value.kind === 'done' });
  exporting.value = { kind: 'running' };
  try {
    const file = format === 'pdf' ? await connect().exportPdf(paper) : await connect().exportWorkbook();
    if (turn !== exportTurn) return;
    const fileName = exportFileName(current.file.name, shown.projectId, current.schedule.projects.length, format);
    saveBlob(file, fileName);
    exporting.value = { kind: 'done', fileName, file, holds };
  } catch (error) {
    noteIfLost(error);
    if (turn === exportTurn) exporting.value = { kind: 'failed', problem: exportProblem(error) };
  }
}

/** Downloads the last export again. */
export function downloadAgain(): void {
  if (exporting.value.kind === 'done') saveBlob(exporting.value.file, exporting.value.fileName);
}

/** Chooses the kind of file to export. What was said about the last one no longer applies. */
export function chooseExportFormat(format: ExportFormat): void {
  batch(() => {
    exportFormat.value = format;
    if (exporting.value.kind !== 'running') exporting.value = { kind: 'idle' };
    if (unlockAsked.value === 'export') unlockAsked.value = null;
  });
}

export function askToUnlock(control: PaidControl): void {
  unlockAsked.value = control;
}

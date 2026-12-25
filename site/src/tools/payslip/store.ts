/**
 * The state of the PayslipSplit screen and everything that changes it. Components read the
 * signals, set the few that are plain settings, and call the functions for everything else; none
 * of them talks to the engine itself.
 */
import { errorCode, saveBlob, wrap } from '@odt/app-kit';
import type { IntakeFile, Remote } from '@odt/app-kit';
import type { BuildResult, PayslipAnalysis } from '@odt/payslip';
import { checkPasswords, previewFileNames } from '@odt/payslip/plan';
import type { EmployeeList, FileNamePreview } from '@odt/payslip/plan';
import type { SheetData } from '@odt/sheets';
import { batch, computed, signal } from '@preact/signals';
import { hasAcceptedType } from '../../ui/intake';
import { unreadable } from '../../ui/problem';
import type { Problem } from '../../ui/problem';
import { startWorker } from '../../ui/start-worker';
import { cellText, employeeLabel, employeeRows, guessColumns, listTable, looksLikeHeader } from './columns';
import type { ListColumns, ListTable } from './columns';
import { defaultPattern } from './file-names';
import { firstDated, maskPassword, passwordOf } from './passwords';
import type { DateForm, Encryption, PasswordProblem } from './passwords';
import type { PayslipApi, PdfFacts } from './payslip.worker';
import workerUrl from './payslip.worker?worker&url';
import { listAndLock, planSplit } from './plan';
import type { Locking, SplitPlan } from './plan';
import { reviewSplit } from './review';
import type { Review, ReviewRow } from './review';
import { listFailure, notAList, pdfFailure, STOPPED, zipName } from './words';

/** The file types of the two things the tool takes. */
export const PDF_TYPES: readonly string[] = ['.pdf'];
export const LIST_TYPES: readonly string[] = ['.xlsx', '.xlsm', '.csv', '.tsv', '.txt'];

/** For the list added before the PDF it goes with. */
const listBeforePdf = (name: string): Problem => ({
  message: `${name} is the employee list, which comes second.`,
  advice: 'Add the payroll PDF first: the one PDF that holds every payslip.',
});
const notAPdf = (name: string): Problem => ({
  message: `${name} is not a PDF.`,
  advice: 'Add the payroll PDF: a file whose name ends in .pdf.',
});
const neither = (name: string): Problem => ({
  message: `${name} was left out.`,
  advice: 'It is neither a PDF nor an employee list, which is an Excel workbook or a CSV file.',
});
const ONE_AT_A_TIME: Problem = {
  message: 'One payroll PDF and one employee list are used at a time.',
  advice: 'The first of each was taken, and the others were left out.',
};
const pdfAsList = (name: string): Problem => ({
  message: `${name} is a PDF.`,
  advice: 'The employee list is an Excel workbook or a CSV file.',
});
const emptyList = (name: string): Problem => ({
  message: `${name} has no rows in it.`,
  advice: 'Add the list with one row for each employee.',
});

const NO_COLUMNS: ListColumns = { name: undefined, id: undefined, password: undefined };

/** The payroll PDF, and what a first reading of it found. */
export interface PdfState {
  /** Tells this file from the one before it, for the worker and for answers that arrive late. */
  id: number;
  file: File;
  /** Null until every page has been read, and for a file that cannot be. */
  facts: PdfFacts | null;
  /** Why the file cannot be used. */
  failure: Problem | null;
}

/** The file the employee list comes from. */
export interface ListState {
  file: File;
  /** Null until the file has been read, and for a file that cannot be. */
  sheets: SheetData[] | null;
  failure: Problem | null;
}

/** The long piece of work that is under way. */
export interface Activity {
  name: 'reading' | 'finding' | 'writing';
  done: number;
  total: number;
}

/** A finished split. */
export interface Finished {
  /** What it was built from. It stands for as long as this is still what the screen would build. */
  plan: SplitPlan;
  built: BuildResult;
  /** Whether the visitor asked for locked files, with a licence or without. */
  lockingAsked: boolean;
  zipName: string;
}

/** An employee whose password cannot be used, and the engine's reason: its characters, or its length. */
export interface UnusablePassword {
  employee: number;
  reason: PasswordProblem;
}

/** An employee's password as it may be shown: whose it is, and the password with most of it hidden. */
export interface PasswordExample {
  employee: number;
  masked: string;
  /** Whether the password is a date, written out the way `dateForm` says. */
  dated: boolean;
}

export const pdf = signal<PdfState | null>(null);
export const list = signal<ListState | null>(null);
export const sheetIndex = signal(0);
export const headerRow = signal(true);
export const columns = signal<ListColumns>(NO_COLUMNS);

/** The settings for locking the files, which the screen sets as the visitor chooses. */
export const wantsPasswords = signal(false);
export const encryption = signal<Encryption>('aes-256');
/** How a password that is a date is written out. */
export const dateForm = signal<DateForm>('DDMMYYYY');
/** The employees whose payslips, which cannot be locked, the visitor chose to write unlocked. */
export const leaveUnlocked = signal<readonly number[]>([]);
/** Whether the visitor's licence key unlocks this tool. The screen keeps it up to date. */
export const licensed = signal(false);

export const activity = signal<Activity | null>(null);
/** What went wrong with the last thing the visitor asked for. */
export const problem = signal<Problem | null>(null);
/** What was wrong with the files last added. */
export const intakeNote = signal<Problem | null>(null);

/** What the visitor decided for a page: an employee's row, or null to leave the page out. */
export const choices = signal<ReadonlyMap<number, number | null>>(new Map());
/** The key of the row whose page is shown. */
export const selectedKey = signal<string | null>(null);
/** Which of that row's pages is shown, counted from 0. */
export const shownIndex = signal(0);
/** Whether the table is narrowed to the rows that have something to say. */
export const onlyFlagged = signal(false);

const typedPattern = signal<string | null>(null);
const typedPeriod = signal<string | null>(null);
/** What the engine found, with what it was found in. */
const found = signal<{ key: string; analysis: PayslipAnalysis } | null>(null);
const finished = signal<Finished | null>(null);

/** Whether every page of the PDF is a picture, so that no payslip can be found in it. */
const scanned = computed(() => {
  const facts = pdf.value?.facts ?? null;
  return facts !== null && facts.pageCount > 0 && facts.textless.length === facts.pageCount;
});

/** Whether the PDF has been read and has text to find payslips by. */
export const pdfReady = computed(() => (pdf.value?.facts ?? null) !== null && !scanned.value);

/** The sheet in use, cut into headings and rows. Null until a list has been read. */
export const table = computed<ListTable | null>(() => {
  const sheet = list.value?.sheets?.[sheetIndex.value];
  return sheet === undefined ? null : listTable(sheet.rows, headerRow.value);
});

/** The rows of the list that are employees. */
export const employees = computed(() => (table.value === null ? [] : employeeRows(table.value, columns.value)));

/** How many rows of the list have something in them and still are no employee: no name and no ID. */
export const rowsLeftOut = computed(() => {
  const filled = table.value?.rows.filter((row) => row.some((text) => text.trim() !== '')).length ?? 0;
  return filled - employees.value.length;
});

/** The list as the engine takes it. Null until the visitor has said where the name or the ID is. */
export const employeeList = computed<EmployeeList | null>(() => {
  const { name, id } = columns.value;
  if (table.value === null || (name === undefined && id === undefined)) return null;
  return { headers: table.value.headers, rows: table.value.rows, nameColumn: name, idColumn: id };
});

/**
 * Everything an analysis depends on, as text: the PDF, and each row's ID and name. An analysis
 * stands for as long as this is unchanged, so a list added again with the same people in it, their
 * passwords filled in, keeps the analysis and the visitor's decisions.
 */
const rosterKey = computed(() => {
  const current = table.value;
  if (pdf.value === null || current === null) return null;
  const { name, id } = columns.value;
  const people = current.rows.map((_, row) => [cellText(current, row, id), cellText(current, row, name)]);
  return JSON.stringify([pdf.value.id, people]);
});

/** What the engine found, for as long as it was found in the PDF and the people now on screen. */
export const analysis = computed(() => {
  const last = found.value;
  return last !== null && last.key === rosterKey.value ? last.analysis : null;
});

/** Whether the payslips were found once and that no longer holds, because the PDF or the people changed. */
export const analysisStale = computed(() => found.value !== null && analysis.value === null);

/** What to call an employee in a sentence: "Ramesh Kumar (EMP001)". */
export function label(employee: number): string {
  return table.value === null ? '' : employeeLabel(table.value, columns.value, employee);
}

export const review = computed<Review | null>(() =>
  analysis.value === null ? null : reviewSplit(analysis.value, choices.value, employees.value, label),
);

/** The rows of the table as it is shown. */
export const rows = computed<ReviewRow[]>(() => {
  const all = review.value?.rows ?? [];
  return onlyFlagged.value ? all.filter((row) => row.notes.length > 0) : all;
});

export const selectedRow = computed(() => rows.value.find((row) => row.key === selectedKey.value) ?? null);

/** The page on show: one of the selected row's. Null when no row is selected or the row has no page. */
export const shownPage = computed(() => {
  const pages = selectedRow.value?.pages ?? [];
  return pages.length === 0 ? null : pages[Math.min(shownIndex.value, pages.length - 1)];
});

/** The pay period that goes into the names: what the visitor typed, or else what the PDF says. */
export const period = computed(() => typedPeriod.value ?? pdf.value?.facts?.period?.label ?? '');

/** The file-name pattern: what the visitor typed, or else the usual one for this list. */
export const pattern = computed(
  () => typedPattern.value ?? defaultPattern({ nameColumn: columns.value.name, idColumn: columns.value.id }),
);

/** How the files are locked. Null when they are not: the switch is off, or there is no licence. */
const locking = computed<Locking | null>(() =>
  wantsPasswords.value && licensed.value
    ? {
        column: columns.value.password,
        dateForm: dateForm.value,
        encryption: encryption.value,
        leaveUnlocked: leaveUnlocked.value,
      }
    : null,
);

/**
 * The list and the lock as the engine gets them, in a build as in every question put to it before
 * one. Null until the list says who is who.
 */
const listForEngine = computed(() =>
  employeeList.value === null ? null : listAndLock(employeeList.value, locking.value),
);

/**
 * The employees whose payslips cannot be locked, by the engine's own rule and with its reason for
 * each: no password, or one that PDF readers would not all read alike. Null when the files are
 * not locked.
 */
const passwordCheck = computed(() => {
  const given = listForEngine.value;
  if (given === null || given.protection === undefined) return null;
  return checkPasswords(given.list, given.protection);
});

/** What a build would do now, and what blocks it. Null until the payslips have been found. */
export const plan = computed<SplitPlan | null>(() => {
  if (employeeList.value === null || review.value === null) return null;
  return planSplit({
    list: employeeList.value,
    review: review.value,
    pattern: pattern.value,
    period: period.value,
    locking: locking.value,
  });
});

/**
 * The pattern as the engine reads it against the list: what is wrong with it, the name of each
 * file, and the fields it can use. Before the payslips are found every employee is named, as if
 * each had a page. Null until the list says who is who.
 */
export const naming = computed<FileNamePreview | null>(() => {
  if (plan.value !== null) return plan.value.naming;
  const given = listForEngine.value;
  return given === null ? null : previewFileNames({ ...given, fileName: pattern.value, period: period.value });
});

/** The file each employee gets, by employee. */
export const fileNameOf = computed(
  () => new Map(naming.value?.names.map(({ employee, fileName }) => [employee, fileName])),
);

/** The name the first payslip gets, as an example of the pattern. Null while there is none to give. */
export const exampleName = computed(() => naming.value?.names.at(0)?.fileName ?? null);

/**
 * The employees whose payslip cannot be locked as things stand: among those who have pages once
 * the payslips are found, and among everyone on the list before that.
 */
export const passwordProblems = computed<{ missing: number[]; unusable: UnusablePassword[] }>(() => {
  const check = passwordCheck.value;
  if (check === null) return { missing: [], unusable: [] };
  const unusable = plan.value?.unusablePassword ?? check.unusable;
  return {
    missing: plan.value?.withoutPassword ?? check.missing,
    unusable: unusable.flatMap((employee) => {
      const reason = check.reasons[employee];
      return reason === 'missing' ? [] : [{ employee, reason }];
    }),
  };
});

/**
 * The example beside the password column: the first employee whose password is a date, so that the
 * way dates are written shows, or failing that the first who has a password at all.
 */
export const passwordExample = computed<PasswordExample | null>(() => {
  const { password } = columns.value;
  const current = table.value;
  if (employeeList.value === null || current === null || password === undefined) return null;
  const dated = firstDated(employeeList.value, password, employees.value);
  const employee = dated ?? employees.value.find((row) => cellText(current, row, password) !== '');
  if (employee === undefined) return null;
  const written = passwordOf(cellText(current, employee, password), dateForm.value);
  return { employee, masked: maskPassword(written), dated: dated !== undefined };
});

/** The finished split, for as long as what it was built from is still what the screen would build. */
export const result = computed(() => {
  const done = finished.value;
  return done !== null && done.plan === plan.value ? done : null;
});

let engine: Remote<PayslipApi> | undefined;
let lastPdf = 0;
let lastList = 0;
let lastRun = 0;

const isAbort = (error: unknown): boolean => error instanceof Error && error.name === 'AbortError';

/** For a call whose answer does not matter. A worker that has died says so on the next call that does. */
const quietly = (call: Promise<unknown> | undefined): void => {
  call?.catch(() => {});
};

/** Marks the start of a long piece of work, in place of whatever was running. */
function begin(first: Activity): number {
  batch(() => {
    activity.value = first;
    problem.value = null;
  });
  return ++lastRun;
}

/**
 * Starts the engine. Call it once the screen has mounted, and not when the first file arrives:
 * the worker carries the PDF reader, and a visitor who goes offline to see that nothing is
 * uploaded must find it already loaded. The function it returns stops the engine.
 */
export function mountStore(): () => void {
  const started = wrap<PayslipApi>(startWorker(workerUrl));
  engine = started;
  return () => {
    started.terminate();
    if (engine === started) engine = undefined;
  };
}

function readPdf(file: File): void {
  const id = ++lastPdf;
  const run = begin({ name: 'reading', done: 0, total: 0 });
  batch(() => {
    pdf.value = { id, file, facts: null, failure: null };
    typedPeriod.value = null;
  });
  const settle = (state: Pick<PdfState, 'facts' | 'failure'>): void => {
    if (pdf.value?.id !== id) return;
    batch(() => {
      pdf.value = { id, file, ...state };
      if (run === lastRun) activity.value = null;
    });
  };
  engine
    ?.inspect(file, (done, total) => {
      if (run === lastRun) activity.value = { name: 'reading', done, total };
    })
    .then(
      (facts) => settle({ facts, failure: null }),
      (error: unknown) => {
        if (!isAbort(error)) settle({ facts: null, failure: pdfFailure(error, file.name) });
      },
    );
}

/** Takes a sheet as the list: guesses whether its first row is headings, and which columns hold what. */
function takeSheet(index: number, sheetRows: string[][], headersBefore: readonly string[] | undefined): void {
  const header = looksLikeHeader(sheetRows[0] ?? []);
  const { headers } = listTable(sheetRows, header);
  // The same list added again, with a password filled in, say: what the visitor chose stays.
  const same = headersBefore !== undefined && headersBefore.join('\n') === headers.join('\n');
  batch(() => {
    sheetIndex.value = index;
    headerRow.value = header;
    if (!same) columns.value = header ? guessColumns(headers) : NO_COLUMNS;
  });
}

function readList(file: File): void {
  const token = ++lastList;
  const headersBefore = table.value?.headers;
  const failed = (failure: Problem): void => {
    if (token === lastList) list.value = { file, sheets: null, failure };
  };
  list.value = { file, sheets: null, failure: null };
  if (!hasAcceptedType(file.name, LIST_TYPES)) {
    failed(hasAcceptedType(file.name, PDF_TYPES) ? pdfAsList(file.name) : notAList(file.name));
    return;
  }
  engine?.readList(file, file.name).then(
    (sheets) => {
      if (token !== lastList) return;
      const filled = sheets.findIndex((sheet) => sheet.rows.some((row) => row.length > 0));
      if (filled === -1) {
        failed(emptyList(file.name));
        return;
      }
      batch(() => {
        list.value = { file, sheets, failure: null };
        takeSheet(filled, sheets[filled].rows, headersBefore);
      });
    },
    (error: unknown) => failed(listFailure(error, file.name)),
  );
}

/**
 * Takes what the visitor added anywhere but the list's own drop zone: a PDF becomes the payroll
 * PDF, a spreadsheet the employee list. `unread` are paths of dropped items the browser could not read.
 */
export function addFiles(added: readonly IntakeFile[], unread: readonly string[] = []): void {
  const pdfs = added.filter(({ file }) => hasAcceptedType(file.name, PDF_TYPES));
  const lists = added.filter(({ file }) => hasAcceptedType(file.name, LIST_TYPES));
  if (pdfs.length === 0 && (lists.length === 0 || pdf.value === null)) {
    // Nothing of what was added can be used now. A drop brings at least one of the two: files, or what was unreadable.
    if (lists.length > 0) intakeNote.value = listBeforePdf(lists[0].file.name);
    else if (unread.length > 0) intakeNote.value = unreadable(unread);
    else if (added.length > 0) intakeNote.value = (pdf.value === null ? notAPdf : neither)(added[0].file.name);
    return;
  }
  intakeNote.value = pdfs.length > 1 || lists.length > 1 ? ONE_AT_A_TIME : null;
  if (pdfs.length > 0) readPdf(pdfs[0].file);
  if (lists.length > 0) readList(lists[0].file);
}

/** Takes what the visitor added to the list's drop zone. A file that is no list is shown there with the reason. */
export function addList(added: readonly IntakeFile[]): void {
  const wanted = added.find(({ file }) => hasAcceptedType(file.name, LIST_TYPES)) ?? added[0];
  if (wanted !== undefined) readList(wanted.file);
}

/** Reads the employees from another sheet of the workbook. */
export function openSheet(index: number): void {
  const sheetRows = list.value?.sheets?.[index]?.rows;
  if (sheetRows !== undefined) takeSheet(index, sheetRows, undefined);
}

/** Says whether the first row of the sheet is headings. Columns that are still open are then guessed from them. */
export function setHeaderRow(on: boolean): void {
  batch(() => {
    headerRow.value = on;
    if (!on || table.value === null) return;
    const guess = guessColumns(table.value.headers);
    const { name, id, password } = columns.value;
    columns.value = { name: name ?? guess.name, id: id ?? guess.id, password: password ?? guess.password };
  });
}

/** Says which column holds the name, the ID or the password; undefined for none. */
export function setColumn(kind: keyof ListColumns, column: number | undefined): void {
  columns.value = { ...columns.value, [kind]: column };
}

export function setPattern(text: string): void {
  typedPattern.value = text;
}

export function setPeriod(text: string): void {
  typedPeriod.value = text;
}

/** Shows a row's page under the table. */
export function selectRow(key: string | null): void {
  batch(() => {
    selectedKey.value = key;
    shownIndex.value = 0;
  });
}

/** Shows another page of the selected row, counted from 0. */
export function showPage(index: number): void {
  shownIndex.value = index;
}

/** Narrows the table to the rows that have something to say, or shows them all again. */
export function setOnlyFlagged(on: boolean): void {
  batch(() => {
    onlyFlagged.value = on;
    if (selectedRow.value === null) selectedKey.value = null;
  });
}

/** Stops what is under way. */
export function cancel(): void {
  lastRun++;
  activity.value = null;
  quietly(engine?.cancel());
}

/** Asks the engine which employee each page belongs to. */
export async function findPayslips(): Promise<void> {
  const file = pdf.value;
  const key = rosterKey.value;
  if (engine === undefined || file === null || employeeList.value === null || key === null) return;
  const run = begin({ name: 'finding', done: 0, total: file.facts?.pageCount ?? 0 });
  try {
    const analysed = await engine.analyse(file.file, employeeList.value, (done, total) => {
      if (run === lastRun) activity.value = { name: 'finding', done, total };
    });
    if (run !== lastRun) return;
    batch(() => {
      found.value = { key, analysis: analysed };
      choices.value = new Map();
      onlyFlagged.value = false;
      activity.value = null;
      // The first page that waits for a decision is shown at once, so the visitor sees what is asked.
      const first = review.value?.undecided[0];
      selectRow(first === undefined ? null : `p${first}`);
    });
  } catch (error) {
    if (run !== lastRun) return;
    batch(() => {
      activity.value = null;
      if (!isAbort(error)) problem.value = pdfFailure(error, file.file.name);
    });
  }
}

/** Shows the row that holds `page`, at that page. */
function follow(page: number): void {
  const row = review.value?.rows.find(({ pages }) => pages.includes(page));
  if (row === undefined) return;
  batch(() => {
    if (onlyFlagged.value && row.notes.length === 0) onlyFlagged.value = false;
    selectedKey.value = row.key;
    shownIndex.value = row.pages.indexOf(page);
  });
}

/**
 * Gives a page to an employee, or leaves it out (null). When the page was waiting for a decision,
 * the next one that still waits is shown; otherwise the page stays on show in its new row.
 */
export function choose(page: number, employee: number | null): void {
  const current = analysis.value;
  if (current === null) return;
  const wasWaiting = review.value?.undecided.includes(page) ?? false;
  const next = new Map(choices.value);
  // Giving a page back to the employee the analysis found for it undoes the visitor's own decision.
  if (employee !== null && employee === current.pages[page].employee) next.delete(page);
  else next.set(page, employee);
  batch(() => {
    choices.value = next;
    const waiting = review.value?.undecided ?? [];
    const onward = wasWaiting ? (waiting.find((other) => other > page) ?? waiting[0]) : undefined;
    follow(onward ?? page);
  });
}

/** Leaves out every page that still waits for a decision. */
export function leaveOutUndecided(): void {
  const waiting = review.value?.undecided ?? [];
  if (waiting.length === 0) return;
  const next = new Map(choices.value);
  for (const page of waiting) next.set(page, null);
  choices.value = next;
}

/** Why a build stopped: something about the PDF itself, or else the work. */
function buildFailure(error: unknown, name: string): Problem {
  const code = errorCode(error);
  const known = code === 'unsupported' || code === 'damaged' || code === 'password-protected' || code === 'worker-crashed';
  return known ? pdfFailure(error, name) : STOPPED;
}

/** Hands the finished ZIP to the browser as a download. */
export function download(): void {
  const done = result.value;
  if (done !== null) saveBlob(done.built.zip, done.zipName);
}

/** Writes the payslips and starts the download. */
export async function split(): Promise<void> {
  const file = pdf.value;
  const current = plan.value;
  const order = current?.order ?? null;
  if (engine === undefined || file === null || current === null || order === null) return;
  finished.value = null;
  const run = begin({ name: 'writing', done: 0, total: current.naming.names.length });
  try {
    const built = await engine.build(file.file, order, (done, total) => {
      if (run === lastRun) activity.value = { name: 'writing', done, total };
    });
    if (run !== lastRun) return;
    batch(() => {
      activity.value = null;
      finished.value = { plan: current, built, lockingAsked: wantsPasswords.value, zipName: zipName(order.period) };
    });
    download();
  } catch (error) {
    if (run !== lastRun) return;
    batch(() => {
      activity.value = null;
      if (!isAbort(error)) problem.value = buildFailure(error, file.file.name);
    });
  }
}

/** One page of the payroll PDF as a PNG `width` pixels wide. */
export function pageImage(page: number, width: number): Promise<Blob> {
  const file = pdf.value;
  if (engine === undefined || file === null) return Promise.reject(new Error('There is no PDF to draw a page of'));
  return engine.pageImage(file.id, file.file, page, width);
}

/** Empties the job: both files, what was found and what was decided. The settings stay. */
export function startOver(): void {
  cancel();
  quietly(engine?.closePdf());
  lastPdf++;
  lastList++;
  batch(() => {
    pdf.value = null;
    list.value = null;
    sheetIndex.value = 0;
    headerRow.value = true;
    columns.value = NO_COLUMNS;
    found.value = null;
    finished.value = null;
    choices.value = new Map();
    selectedKey.value = null;
    shownIndex.value = 0;
    onlyFlagged.value = false;
    typedPeriod.value = null;
    leaveUnlocked.value = [];
    problem.value = null;
    intakeNote.value = null;
  });
}

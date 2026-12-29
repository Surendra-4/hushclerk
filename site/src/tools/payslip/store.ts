/**
 * The state of the PayslipSplit screen and everything that changes it. Components read the
 * signals, set the few that are plain settings, and call the functions for everything else; none
 * of them talks to the engine itself.
 */
import { errorCode, saveBlob, wrap } from '@odt/app-kit';
import type { IntakeFile, Remote } from '@odt/app-kit';
import type { BuildResult, PayslipAnalysis } from '@odt/payslip';
import { checkPasswords, placeOf, previewFileNames } from '@odt/payslip/plan';
import type { EmployeeList, FileNamePreview, PdfReading } from '@odt/payslip/plan';
import type { SheetData } from '@odt/sheets';
import { batch, computed, signal } from '@preact/signals';
import { hasAcceptedType } from '../../ui/intake';
import { listed } from '../../ui/format-count';
import { emptyFile, NOT_STARTED, unreadable } from '../../ui/problem';
import type { Problem } from '../../ui/problem';
import { startWorker } from '../../ui/start-worker';
import { cellText, employeeLabel, employeeRows, guessColumns, listTable, looksLikeHeader } from './columns';
import type { ListColumns, ListTable } from './columns';
import { defaultPattern } from './file-names';
import { firstDated, maskPassword, passwordOf } from './passwords';
import type { DateForm, Encryption, PasswordProblem } from './passwords';
import type { PayslipApi } from './payslip.worker';
import workerUrl from './payslip.worker?worker&url';
import { pdfJob } from './pdfs';
import type { AddedPdf, UsedPdf } from './pdfs';
import { lateFocus, type MayFocus } from '../../ui/late-focus';
import { listAndLock, planSplit } from './plan';
import { LONGEST_PRESS } from './press';
import type { Locking, SplitPlan } from './plan';
import { reviewSplit } from './review';
import type { Review, ReviewRow } from './review';
import { listFailure, notAList, notSplit, pdfFault, pdfProblem, STOPPED, zipName } from './words';
import type { PdfFault } from './words';

/** The file types of the two things the tool takes. */
export const PDF_TYPES: readonly string[] = ['.pdf'];
export const LIST_TYPES: readonly string[] = ['.xlsx', '.xlsm', '.csv', '.tsv', '.txt'];

const notAPdf = (name: string): Problem => ({
  message: `${name} is not a PDF.`,
  advice: 'Add the payroll PDF: a file whose name ends in .pdf.',
});
const neither = (names: readonly string[]): Problem =>
  names.length === 1
    ? {
        message: `${names[0]} was left out.`,
        advice: 'It is neither a PDF nor an employee list, which is an Excel workbook or a CSV file.',
      }
    : {
        message: `${listed(names)} were left out.`,
        advice: 'They are neither PDFs nor employee lists, which are Excel workbooks or CSV files.',
      };
const oneList = (name: string): Problem => ({
  message: 'One employee list is used at a time.',
  advice: `${name} was taken, and the other lists were left out.`,
});
const pdfAsList = (name: string): Problem => ({
  message: `${name} is a PDF.`,
  advice: 'The employee list is an Excel workbook or a CSV file.',
});
const emptyList = (name: string): Problem => ({
  message: `${name} has no rows in it.`,
  advice: 'Add the list with one row for each employee.',
});

const NO_COLUMNS: ListColumns = { name: undefined, id: undefined, password: undefined };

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
  /** What `done` and `total` count. PDFs are counted by the file, and one by itself by its pages. */
  unit: 'file' | 'page' | 'payslip';
  /** Set while the pages are gone through a second time, as they are where a file does not read like the payslips. */
  again?: boolean;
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

/** Every PDF the visitor added, in the order they came. */
export const pdfs = signal<readonly AddedPdf[]>([]);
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
export const intakeNotes = signal<readonly Problem[]>([]);
/**
 * List files that came in beside payslips and were not taken, and the name of the list the job had. `failure` says why
 * the one that was offered could not be taken after all.
 */
export const unusedList = signal<{ files: readonly File[]; current: string; failure?: Problem } | null>(null);
/** The offer that the visitor last asked for. */
const askedFor = signal<object | null>(null);
/** Whether the list that is offered was asked for and is still being read. */
export const readingUnused = computed(() => unusedList.value !== null && unusedList.value === askedFor.value);
/** How many files the visitor took out by keeping one pay period. Null once files are added again. */
export const otherPeriods = signal<number | null>(null);

/** What the visitor decided for a page: an employee's row, or null to leave the page out. */
export const choices = signal<ReadonlyMap<number, number | null>>(new Map());
/** The key of the row whose page is shown. */
export const selectedKey = signal<string | null>(null);
/** Which of that row's pages is shown, counted from 0. */
export const shownIndex = signal(0);
/** Whether the visitor asked for the rows that need a look, and no others. */
const onlyFlagged = signal(false);

const typedPattern = signal<string | null>(null);
const typedPeriod = signal<string | null>(null);
/** The month the PDFs named last, if they ever named one: what a typed pay period was typed over. */
let lastNamed: string | undefined;
/** The months that the visitor said are one pay period all the same, as the text the question about them is known by. */
const onePeriod = signal<string | null>(null);
/** What the engine found, with what it was found in. */
const found = signal<{ key: string; analysis: PayslipAnalysis } | null>(null);
const finished = signal<Finished | null>(null);

/** The PDFs sorted out: which are used, in which order, and what is to be said of the others. */
export const job = computed(() => pdfJob(pdfs.value));

const isWaiting = ({ reading, fault }: AddedPdf): boolean => reading === null && fault === null;

/** Whether PDFs that were added are still to be read. */
export const readingPdfs = computed(() => pdfs.value.some(isWaiting));

/** Whether there is a PDF that has been read and has text to find payslips by. */
export const pdfReady = computed(() => job.value.files.length > 0);

const periodsKey = computed(() => job.value.periods.map(({ period }) => period.label).sort().join(' '));

/** Whether the PDFs are for several months, and the visitor has not said what to make of that. */
export const periodsOpen = computed(() => job.value.periods.length > 1 && periodsKey.value !== onePeriod.value);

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
 * Everything an analysis depends on, as text: the PDFs, and each row's ID and name. An analysis
 * stands for as long as this is unchanged, so a list added again with the same people in it, their
 * passwords filled in, keeps the analysis and the visitor's decisions.
 */
const rosterKey = computed(() => {
  const current = table.value;
  if (pdfs.value.length === 0 || current === null) return null;
  const { name, id } = columns.value;
  const people = current.rows.map((_, row) => [cellText(current, row, id), cellText(current, row, name)]);
  const waiting = pdfs.value.filter(isWaiting);
  return JSON.stringify([job.value.files.map((file) => file.id), waiting.map((file) => file.id), people]);
});

/** What the engine found, for as long as it was found in the PDFs and the people now on screen. */
export const analysis = computed(() => {
  const last = found.value;
  return last !== null && last.key === rosterKey.value ? last.analysis : null;
});

/** Whether the payslips were found once and that no longer holds, because the PDFs or the people changed. */
export const analysisStale = computed(() => found.value !== null && analysis.value === null);

/** What to call an employee in a sentence: "Ramesh Kumar (EMP001)". */
export function label(employee: number): string {
  return table.value === null ? '' : employeeLabel(table.value, columns.value, employee);
}

/** An employee by the name alone, or by whatever else the list calls them. */
const nameAlone = (employee: number): string =>
  table.value === null ? '' : cellText(table.value, employee, columns.value.name) || label(employee);

export const review = computed<Review | null>(() =>
  analysis.value === null ? null : reviewSplit(analysis.value, choices.value, employees.value, label, nameAlone),
);

/** The rows that need a look. What the visitor has decided needs none. */
export const flaggedRows = computed(() => (review.value?.rows ?? []).filter((row) => row.flag !== null));

/** Whether the table is narrowed to those. With the last of them decided, all rows are back. */
export const narrowed = computed(() => onlyFlagged.value && flaggedRows.value.length > 0);

/** The rows of the table as it is shown. */
export const rows = computed<ReviewRow[]>(() => (narrowed.value ? flaggedRows.value : (review.value?.rows ?? [])));

/**
 * The row whose page is under the table. It need not be one the narrowed table has: a page that was decided
 * into a row that needs no look stays on show.
 */
export const selectedRow = computed(() => review.value?.rows.find((row) => row.key === selectedKey.value) ?? null);

/** The page on show: one of the selected row's. Null when no row is selected or the row has no page. */
export const shownPage = computed(() => {
  const pages = selectedRow.value?.pages ?? [];
  return pages.length === 0 ? null : pages[Math.min(shownIndex.value, pages.length - 1)];
});

/** The pay period that most of the PDFs name. Null when none does. */
export const suggestedPeriod = computed(() => job.value.periods.at(0)?.period ?? null);

/** The pay period that goes into the names: what the visitor typed, or else what the PDFs say. */
export const period = computed(() => typedPeriod.value ?? suggestedPeriod.value?.label ?? '');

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

/**
 * The fields to offer for the pattern: what the engine takes with this list, but never the column chosen
 * for the passwords, whether the files are locked or not. Null until the list says who is who.
 */
export const offeredFields = computed<string[] | null>(() => {
  const list = employeeList.value;
  if (list === null) return null;
  const { password } = columns.value;
  // Asked as of locked files, and of no employee's: only the fields are wanted.
  const protection = password === undefined ? undefined : { passwordColumn: password, encryption: encryption.value };
  return previewFileNames({ list, fileName: '', period: '', assignment: [], protection }).fields;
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
/** The files that came as the sample's, however often it was asked for. They never stand in a job beside the visitor's own. */
const samples = new WeakSet<File>();
/** What came of PDFs that were read, until the screen is told of all of them at once. */
const outcomes = new Map<number, Pick<AddedPdf, 'reading' | 'fault'>>();
/** The PDF that a split stopped at though nothing is known to be wrong with it. A new one of its name takes its place. */
let stuck: File | null = null;

/** Whether the first button of the mouse or a finger is down, and who waits for it to come up. */
let isPressed = false;
let waitingForRelease: (() => void)[] = [];
/** Only such a press is one that makes a click. Another button opens a menu, which may keep the release to itself. */
const press = ({ isPrimary, button }: PointerEvent): void => {
  if (isPrimary && button === 0) isPressed = true;
};
/** A second finger that comes up leaves the first one down. */
const release = (event?: PointerEvent): void => {
  if (event?.isPrimary === false) return;
  isPressed = false;
  // After the click that the release makes.
  const waiting = waitingForRelease;
  waitingForRelease = [];
  for (const go of waiting) setTimeout(go);
};
/** Resolves once nothing is held down. What appears during a press moves what is pressed from under it, and the press is lost. */
const whenReleased = (): Promise<void> =>
  isPressed
    ? new Promise((resolve) => {
        waitingForRelease.push(resolve);
        setTimeout(resolve, LONGEST_PRESS);
      })
    : Promise.resolve();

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
  addEventListener('pointerdown', press, true);
  addEventListener('pointerup', release, true);
  addEventListener('pointercancel', release, true);
  return () => {
    removeEventListener('pointerdown', press, true);
    removeEventListener('pointerup', release, true);
    removeEventListener('pointercancel', release, true);
    release();
    started.terminate();
    if (engine === started) engine = undefined;
  };
}

/**
 * Changes the PDFs of the job. A pay period that was typed over another goes with the files it was typed for: with
 * PDFs for another month. It stays while there is none that says a month, as after a split that was refused.
 */
function setPdfs(next: readonly AddedPdf[]): void {
  batch(() => {
    pdfs.value = next;
    const now = suggestedPeriod.value?.label;
    if (now === undefined) return;
    if (lastNamed !== undefined && now !== lastNamed) typedPeriod.value = null;
    lastNamed = now;
  });
}

/** Puts what came of the PDFs that were read on the screen. */
function tellOutcomes(): void {
  if (outcomes.size === 0) return;
  setPdfs(pdfs.value.map((entry) => ({ ...entry, ...outcomes.get(entry.id) })));
  outcomes.clear();
}

/** Reads one PDF and keeps what came of it. Does nothing more when the reading was stopped for something else. */
async function readPdf({ id, file }: AddedPdf, onProgress: (done: number, total: number) => void): Promise<void> {
  if (engine === undefined) return;
  let outcome: { reading: PdfReading | null; fault: PdfFault | null } = { reading: null, fault: 'empty' };
  if (file.size > 0) {
    try {
      outcome = { reading: await engine.readPdf(file, onProgress), fault: null };
    } catch (error) {
      if (isAbort(error)) return;
      outcome = { reading: null, fault: pdfFault(error) };
    }
  }
  if (pdfs.value.some((entry) => entry.id === id)) outcomes.set(id, outcome);
}

/** Reads every PDF that is still to be read, one after the other. A file that cannot be used does not stop the rest. */
async function readPdfs(): Promise<void> {
  tellOutcomes();
  const waiting = pdfs.value.filter(isWaiting);
  const [only, ...others] = waiting;
  if (engine === undefined || only === undefined) return;
  const several = others.length > 0;
  const run = begin({ name: 'reading', done: 0, total: several ? waiting.length : 0, unit: several ? 'file' : 'page' });
  const tell = (done: number, total: number): void => {
    if (run === lastRun) activity.value = { name: 'reading', done, total, unit: several ? 'file' : 'page' };
  };
  for (const [index, entry] of waiting.entries()) {
    await readPdf(entry, several ? () => {} : tell);
    // Files that were added in the meantime are read by a run of their own, and so is what this one left.
    if (run !== lastRun) return;
    if (several) tell(index + 1, waiting.length);
  }
  await whenReleased();
  if (run !== lastRun) return;
  batch(() => {
    tellOutcomes();
    activity.value = null;
  });
}

/** Says which files are the sample's, before they are added. */
export function expectSample(files: readonly File[]): void {
  for (const file of files) samples.add(file);
}

/** The files the job holds now: its PDFs, and the list. */
const held = (): File[] => [...pdfs.value.map(({ file }) => file), ...(list.value === null ? [] : [list.value.file])];
const holdsSample = (): boolean => held().some((file) => samples.has(file));
const holdsOwn = (): boolean => held().some((file) => !samples.has(file));

function addPdfs(added: readonly IntakeFile[]): void {
  const paths = new Set(added.map(({ path }) => path));
  const isBack = stuck !== null && added.some(({ file }) => file.name === stuck?.name);
  // By what the job makes of them: a scan, or a PDF with no pages, was read, and is of no use all the same.
  const unusable = new Set(job.value.faults.flatMap(({ files }) => files.map(({ id }) => id)));
  otherPeriods.value = null;
  setPdfs([
    // A file that could not be used gives way to another of the same name: most likely it was put right.
    ...pdfs.value.filter(({ id, file, path }) => (!unusable.has(id) || !paths.has(path)) && !(isBack && file === stuck)),
    ...added.map(({ file, path }) => ({ id: ++lastPdf, file, path, reading: null, fault: null })),
  ]);
  void readPdfs();
}

/** Takes PDFs out of the job. */
export function takeOut(ids: readonly number[]): void {
  const gone = new Set(ids);
  setPdfs(pdfs.value.filter(({ id }) => !gone.has(id)));
}

/** Keeps the PDFs of one pay period, which is at `index` among those of the job, and takes those of the others out. */
export function keepPeriod(index: number): void {
  const others = job.value.periods.flatMap(({ files }, other) => (other === index ? [] : files.map(({ id }) => id)));
  takeOut(others);
  otherPeriods.value = others.length;
}

/** Goes on with PDFs that name different months: the visitor says they are for one pay period. */
export function acceptPeriods(): void {
  onePeriod.value = periodsKey.value;
}

/** Takes a sheet as the list: guesses whether its first row is headings, and which columns hold what. */
function takeSheet(index: number, sheetRows: string[][], headersBefore: readonly string[] | undefined): void {
  const header = looksLikeHeader(sheetRows[0] ?? []);
  const { headers } = listTable(sheetRows, header);
  // The same list added again, with a password filled in, say: what the visitor chose stays.
  const same = headersBefore !== undefined && headersBefore.join('\n') === headers.join('\n');
  batch(() => {
    // It names rows, and these are other rows: nobody's payslip goes out unlocked on a choice made for another list.
    leaveUnlocked.value = [];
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
  batch(() => {
    // Another list is in the place of the one that a list was not used beside.
    unusedList.value = null;
    list.value = { file, sheets: null, failure: null };
  });
  if (!hasAcceptedType(file.name, LIST_TYPES)) {
    failed(hasAcceptedType(file.name, PDF_TYPES) ? pdfAsList(file.name) : notAList(file.name));
    return;
  }
  if (file.size === 0) {
    failed(emptyFile(file.name));
    return;
  }
  void readRows(file)?.then((read) => {
    if (token !== lastList) return;
    if ('failure' in read) failed(read.failure);
    else takeList(file, read, headersBefore);
  });
}

/** What a list file holds: its sheets, and which is the first with rows in it. Or why it cannot be used. */
type ListRead = { sheets: SheetData[]; filled: number } | { failure: Problem };

/** Has the engine read a list file that is not empty. Undefined where there is no engine. */
function readRows(file: File): Promise<ListRead> | undefined {
  return engine?.readList(file, file.name).then(
    (sheets): ListRead => {
      const filled = sheets.findIndex((sheet) => sheet.rows.some((row) => row.length > 0));
      return filled === -1 ? { failure: emptyList(file.name) } : { sheets, filled };
    },
    (error: unknown): ListRead => ({ failure: listFailure(error, file.name) }),
  );
}

/** Puts what was read in the place of the job's list. `headersBefore` are those of the list that was there. */
function takeList(file: File, { sheets, filled }: { sheets: SheetData[]; filled: number }, headersBefore: readonly string[] | undefined): void {
  batch(() => {
    list.value = { file, sheets, failure: null };
    takeSheet(filled, sheets[filled].rows, headersBefore);
  });
}

/** The list among files that may each be one: a workbook or a CSV file before a text file, which may be anything. */
const likeliestList = (lists: readonly IntakeFile[]): IntakeFile | undefined =>
  lists.find(({ file }) => !hasAcceptedType(file.name, ['.txt'])) ?? lists.at(0);

/**
 * Takes what the visitor added anywhere but the list's own controls: PDFs join the job, and a spreadsheet
 * becomes the employee list if the job has none. `unread` are paths of dropped items the browser could not read.
 *
 * The sample is one whole thing: the first file of the visitor's own ends it, PDFs and list, and the sample
 * asked for over the visitor's own files takes the place of all of them.
 */
export function addFiles(added: readonly IntakeFile[], unread: readonly string[] = []): void {
  // In one go, so that the screen never stands between the two jobs.
  batch(() => takeIn(added, unread));
}

function takeIn(added: readonly IntakeFile[], unread: readonly string[]): void {
  const isPdf = ({ file }: IntakeFile): boolean => hasAcceptedType(file.name, PDF_TYPES);
  const isList = ({ file }: IntakeFile): boolean => hasAcceptedType(file.name, LIST_TYPES);
  const newPdfs = added.filter(isPdf);
  const lists = added.filter(isList);
  const others = added.filter((file) => !isPdf(file) && !isList(file));
  const employees = likeliestList(lists);
  const isSample = added.length > 0 && added.every(({ file }) => samples.has(file));
  if (isSample ? holdsOwn() : holdsSample() && newPdfs.length + lists.length > 0) startOver();
  // Only the list's own control puts another list in the place of the one the job has. By any other way in it
  // is offered beside that one: a folder holds files that are no list, and last month's list looks like this
  // month's. A list that could not be read gives way, and the sample's brings no choice with it.
  const current = list.value;
  const keeps = !isSample && current !== null && current.failure === null;
  if (keeps && lists.length > 0) unusedList.value = { files: lists.map(({ file }) => file), current: current.file.name };
  const notes: Problem[] = [];
  if (unread.length > 0) notes.push(unreadable(unread));
  if (!keeps && lists.length > 1 && employees !== undefined) notes.push(oneList(employees.file.name));
  if (newPdfs.length === 0 && pdfs.value.length === 0) {
    // The list is kept until there is a PDF. It may also be here first though the PDFs were chosen first.
    if (employees === undefined && others.length > 0) notes.push(notAPdf(others[0].file.name));
    intakeNotes.value = notes.slice(-1);
  } else {
    if (others.length > 0) notes.push(neither(others.map(({ file }) => file.name)));
    intakeNotes.value = notes;
    if (newPdfs.length > 0) addPdfs(newPdfs);
  }
  if (employees !== undefined && !keeps) readList(employees.file);
}

/** Takes what the visitor added to the list's drop zone. A file that is no list is shown there with the reason. */
export function addList(added: readonly IntakeFile[]): void {
  const wanted = added.find(({ file }) => hasAcceptedType(file.name, LIST_TYPES)) ?? added[0];
  if (wanted === undefined) return;
  batch(() => {
    // The visitor's own, over the sample's: the sample goes, with its PDFs.
    if (!samples.has(wanted.file) && holdsSample()) startOver();
    readList(wanted.file);
  });
}

/**
 * Takes the list that was not used after all. It is read before it takes the place of the job's list: a file that was
 * saved again since it was added cannot be read in every browser, and the job must not lose its list to that.
 * Resolves once the list is taken, or once the note says that it could not be.
 */
export async function takeUnusedList(): Promise<void> {
  const offered = unusedList.value;
  const [file, ...others] = offered?.files ?? [];
  // Asked for once: a second press while it is read changes nothing.
  if (offered === null || file === undefined || others.length > 0 || readingUnused.value) return;
  const headersBefore = table.value?.headers;
  // Said before the reading, which may have to wait its turn behind the PDFs.
  askedFor.value = offered;
  const read = file.size === 0 ? { failure: emptyFile(file.name) } : await readRows(file);
  // Answered in another way while it was read: another list, other files offered, "Dismiss" or "Start over".
  if (read === undefined || unusedList.value !== offered) return;
  if ('failure' in read) {
    unusedList.value = { ...offered, failure: read.failure };
    return;
  }
  // The job's own list may still be being read: it must not land on this one.
  lastList++;
  batch(() => {
    unusedList.value = null;
    takeList(file, read, headersBefore);
  });
}

/** Lets the list that was not used be. */
export function dismissUnusedList(): void {
  unusedList.value = null;
}

/** Reads the employees from another sheet of the workbook. */
export function openSheet(index: number): void {
  const sheetRows = list.value?.sheets?.[index]?.rows;
  if (sheetRows !== undefined) takeSheet(index, sheetRows, undefined);
}

/** Says whether the first row of the sheet is headings. Columns that are still open are then guessed from them. */
export function setHeaderRow(on: boolean): void {
  batch(() => {
    leaveUnlocked.value = [];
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
  // Typed for PDFs that are all read and name no month: it was typed over none.
  if (!readingPdfs.value && suggestedPeriod.value === null) lastNamed = undefined;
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
    // A press lets go of a row that the table then lacks.
    if (!rows.value.some((row) => row.key === selectedKey.value)) selectedKey.value = null;
  });
}

/** With nothing left to look at the filter goes off, so that a row that is flagged later does not bring it back. */
function dropSpentFilter(): void {
  if (flaggedRows.value.length === 0) onlyFlagged.value = false;
}

/** Stops what is under way. */
export function cancel(): void {
  lastRun++;
  activity.value = null;
  quietly(engine?.cancel());
}

/** Why the work stopped, when it was not the visitor who stopped it. */
const stopped = (error: unknown): Problem => (errorCode(error) === 'worker-crashed' ? NOT_STARTED : STOPPED);

/** Whether the first page to decide may still be given the focus once what was asked for is found. */
export let mayFocusFound: MayFocus = () => false;

/** Asks the engine which employee each page belongs to. */
export async function findPayslips(): Promise<void> {
  mayFocusFound = lateFocus();
  const { files, pageCount } = job.value;
  const key = rosterKey.value;
  if (engine === undefined || files.length === 0 || employeeList.value === null || key === null) return;
  const run = begin({ name: 'finding', done: 0, total: pageCount, unit: 'page' });
  try {
    const read = files.map(({ name, reading }) => ({ name, reading }));
    const analysed = await engine.analyse(read, employeeList.value, (done, total) => {
      if (run !== lastRun) return;
      const { done: before = 0, again = false } = activity.value ?? {};
      activity.value = { name: 'finding', done, total, unit: 'page', again: again || done <= before };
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
      if (!isAbort(error)) problem.value = stopped(error);
    });
  }
}

/** Shows the row that holds `page`, at that page. */
function follow(page: number): void {
  const row = review.value?.rows.find(({ pages }) => pages.includes(page));
  if (row === undefined) return;
  batch(() => {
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
    dropSpentFilter();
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
  batch(() => {
    choices.value = next;
    dropSpentFilter();
  });
}

/** Hands the finished ZIP to the browser as a download. */
export function download(): void {
  const done = result.value;
  if (done !== null) saveBlob(done.built.zip, done.zipName);
}

/**
 * Takes the PDFs that stopped a split out of the job, with the reason in step 1. There they can be added again, or the
 * split made without them. What was found is found anew then: the files may have changed.
 */
function stopBy(stopping: readonly UsedPdf[], fault: PdfFault): void {
  const ids = new Set(stopping.map(({ id }) => id));
  setPdfs(pdfs.value.map((entry) => (ids.has(entry.id) ? { ...entry, reading: null, fault } : entry)));
  // By the names they have in step 1 from now on: where one had a copy in the job, that has taken over its name.
  const names = job.value.faults.flatMap(({ files }) => files.filter(({ id }) => ids.has(id)).map(({ name }) => name));
  const { message } = pdfProblem(fault, names);
  const them = names.length === 1 ? 'it' : 'them';
  problem.value = { message, advice: `Nothing was downloaded. In step 1, add ${them} again or leave ${them} out, then find the payslips again.` };
}

/** Writes the payslips and starts the download. */
export async function split(): Promise<void> {
  const { files } = job.value;
  const checked = analysis.value;
  const current = plan.value;
  const order = current?.order ?? null;
  if (engine === undefined || checked === null || current === null || order === null) return;
  finished.value = null;
  const run = begin({ name: 'writing', done: 0, total: current.naming.names.length, unit: 'payslip' });
  try {
    const sources = checked.files.map((source, index) => ({ ...source, pdf: files[index].file }));
    const outcome = await engine.build(sources, order, (done, total) => {
      if (run === lastRun) activity.value = { name: 'writing', done, total, unit: 'payslip' };
    });
    if (run !== lastRun) return;
    if ('stoppedBy' in outcome) {
      const { files: stopping, code } = outcome.stoppedBy;
      const those = stopping.map((file) => files[file]);
      batch(() => {
        activity.value = null;
        if (code !== 'not-split') {
          stopBy(those, pdfFault(code));
          return;
        }
        stuck = those[0].file;
        problem.value = notSplit(those[0].name);
      });
      return;
    }
    const { built } = outcome;
    // What stopped a split once did not stop this one: a file of that name is a file like any other again.
    stuck = null;
    batch(() => {
      activity.value = null;
      finished.value = { plan: current, built, lockingAsked: wantsPasswords.value, zipName: zipName(order.period) };
    });
    download();
  } catch (error) {
    if (run !== lastRun) return;
    batch(() => {
      activity.value = null;
      if (!isAbort(error)) problem.value = stopped(error);
    });
  }
}

/** One page of the job as a PNG `width` pixels wide. */
export function pageImage(page: number, width: number): Promise<Blob> {
  const { files } = job.value;
  if (engine === undefined || analysis.value === null) return Promise.reject(new Error('There is no PDF to draw a page of'));
  const place = placeOf(page, analysis.value.files);
  const { id, file } = files[place.file];
  return engine.pageImage(id, file, place.page, width);
}

/** Empties the job: the PDFs, the list, what was found and what was decided. The settings stay. */
export function startOver(): void {
  cancel();
  quietly(engine?.closePdf());
  lastList++;
  outcomes.clear();
  stuck = null;
  lastNamed = undefined;
  batch(() => {
    pdfs.value = [];
    onePeriod.value = null;
    otherPeriods.value = null;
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
    intakeNotes.value = [];
    unusedList.value = null;
  });
}

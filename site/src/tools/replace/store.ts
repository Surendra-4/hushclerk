/**
 * The state of the Batch Replace screen and everything that changes it. Components read the
 * signals and call the functions; none of them talks to the engine itself.
 */
import { errorCode, mapConcurrent, pickSaveFolder, saveBlob, saveToFolder } from '@odt/app-kit';
import type { IntakeFile, OutputFile } from '@odt/app-kit';
import { defaultOptions, legacyFormatIssue } from '@odt/replace';
import type { EngineOptions, FileReport, OfficeKind, Rule } from '@odt/replace';
import { batch, computed, effect, signal } from '@preact/signals';
import { freeFileLimit } from '../../content/pricing';
import { counted } from '../../ui/format-count';
import { NOT_STARTED } from '../../ui/problem';
import type { Problem } from '../../ui/problem';
import { startEnginePool } from './engine-pool';
import type { Engine, EnginePool } from './engine-pool';
import { replacesSample, withAdded } from './files';
import type { JobFile } from './files';
import { atFreeLimit, filesToChange, previewRows, thingsToCheck, totalsOf, withSwitched } from './preview';
import type { CheckItem, FileResult, Note, Results, SwitchedOff } from './preview';
import { bundleOf, changeRows, notChangedRows, outcomeOf } from './report';
import type { FileFate } from './report';
import { edited, newRule, pasteIntoFind, usableRules, withoutSample, withSample, withSpareRule } from './rules';
import type { RuleDraft } from './rules';
import { loadSettings, saveSettings } from './settings';
import { SAMPLE_CHANGES } from './words';

/** The name of the download. */
export const ZIP_NAME = 'updated-files.zip';

/** Results arrive file by file; the screen is told about them at most this often. */
const PUBLISH_EVERY_MS = 150;

const NOT_OFFICE: Note = {
  severity: 'error',
  message: 'This is not a Word, PowerPoint or Excel file, so it is left out.',
};

const NOT_READ: Note = {
  severity: 'error',
  message:
    'This file could not be read. It may have been moved, renamed or changed since you added it; add it again.',
};

const NOT_ADDED: Note = {
  severity: 'error',
  message: 'Your browser could not read this item, so it was not added.',
};

const NOT_WRITTEN =
  'This file could not be changed. It may have been moved, renamed or changed since you added it; add it again.';

const HELD = `This file has matches but was not changed: without a paid plan a job changes up to ${counted(freeFileLimit, 'file')}.`;

const STOPPED: Problem = {
  message: 'The job stopped before it was finished.',
  advice: 'Nothing was downloaded, and your files are untouched. Try again.',
};

const NOT_SAVED: Problem = {
  message: 'The files could not be saved to that folder.',
  advice: 'Pick another folder, or download the ZIP instead.',
};

/** How to name what a file holds, and the ending its name should have, when the two disagree. */
const INSIDE: Readonly<Record<OfficeKind, string>> = {
  word: 'a Word file, but its name does not end in .docx',
  powerpoint: 'a PowerPoint file, but its name does not end in .pptx',
  excel: 'an Excel file, but its name does not end in .xlsx',
};

/** A preview: what the engine found with one list of rules and one set of options. */
export interface Preview {
  /** The rules and options it ran with, as text to hold against what they are now. */
  key: string;
  /** The rules as the engine got them: a match's `rule` is a position in this list. */
  rules: readonly Rule[];
  options: EngineOptions;
  results: Results;
}

/** What is under way. */
export type Activity = { name: 'checking' | 'replacing'; done: number; total: number } | { name: 'packing' };

/** A finished job. */
export interface Finished {
  /** What the job was run from. It stands for as long as these two are what the screen shows. */
  preview: Preview;
  off: SwitchedOff;
  listed: readonly JobFile[];
  /** The rewritten files, by file id. */
  outputs: ReadonlyMap<number, Blob>;
  reports: readonly OutputFile[];
  replacements: number;
  /** Files with matches that wait for a licence. */
  held: number;
  /** Paths of the files that could not be changed when it came to it. */
  failed: readonly string[];
  /** What the archive holds, which is also what goes into a folder. */
  entries: readonly OutputFile[];
  zip: Blob;
}

/** The files of the job, in the order they were added. */
export const files = signal<readonly JobFile[]>([]);
/** The list of changes as it is being edited, always ending in a blank rule. */
export const rules = signal<readonly RuleDraft[]>(withSpareRule([]));
export const options = signal<EngineOptions>(defaultOptions);
/** Whether the download also holds the files that were not changed. */
export const includeUnchanged = signal(false);
/** Whether the visitor's licence key unlocks this tool. The screen keeps it up to date. */
export const licensed = signal(false);

/** Why each file that is not taken is left out, by file id. */
const refusals = signal<ReadonlyMap<number, Note>>(new Map());
/** Paths of dropped items the browser could not read. */
export const unreadPaths = signal<readonly string[]>([]);

/** The last preview, also while it is being made and after it has gone out of date. */
export const preview = signal<Preview | null>(null);
export const switchedOff = signal<SwitchedOff>(new Map());
/** What is running, or null when the screen is waiting for the visitor. */
export const activity = signal<Activity | null>(null);
/** What went wrong with the last thing the visitor asked for. */
export const problem = signal<Problem | null>(null);
/** Lines of a pasted list that did not fit in the list of changes. */
export const pasteLeftOut = signal(0);
/** Where the last "Save to a folder" put the files. */
export const savedTo = signal<{ folder: string; count: number } | null>(null);

/** Positions of the rules the preview is narrowed to; empty shows every rule's matches. */
export const ruleFilter = signal<ReadonlySet<number>>(new Set());
export const onlyWithMatches = signal(false);
/** Ids of the files whose matches are folded away. */
export const collapsed = signal<ReadonlySet<number>>(new Set());

const finished = signal<Finished | null>(null);
const askedToReplace = signal(false);

const usable = computed(() => usableRules(rules.value));
const ruleKey = computed(() => JSON.stringify([usable.value.rules, options.value]));

/** Whether there is anything the engine can look for. */
export const hasUsableRule = computed(() => usable.value.rules.length > 0);

/** The files the tool takes. */
export const officeFiles = computed(() => files.value.filter((file) => file.kind !== null));

/** True when a rule or an option has changed since the preview was made. */
export const rulesChanged = computed(() => preview.value !== null && preview.value.key !== ruleKey.value);

/** How many of the files the tool takes the preview has not read: added since, or left when it was cancelled. */
export const unchecked = computed(() => {
  const current = preview.value;
  return current === null ? 0 : officeFiles.value.filter((file) => !current.results.has(file.id)).length;
});

/** True when the preview no longer says what a run would do. */
export const stale = computed(() => rulesChanged.value || unchecked.value > 0);

const NO_RESULTS: Results = new Map();
const results = computed(() => preview.value?.results ?? NO_RESULTS);

/** What the preview found, in numbers. */
export const totals = computed(() => totalsOf(results.value, preview.value?.rules.length ?? 0));

/** The files a run would change now. */
export const changing = computed(() => filesToChange(files.value, results.value, switchedOff.value));

/** How many matches are switched off. */
export const switchedOffCount = computed(() => {
  let count = 0;
  for (const ids of switchedOff.value.values()) count += ids.size;
  return count;
});

/** The preview as the rows of its list, after the filters. */
export const rows = computed(() =>
  previewRows(files.value, results.value, {
    rules: ruleFilter.value,
    onlyWithMatches: onlyWithMatches.value,
    collapsed: collapsed.value,
  }),
);

/** Everything listed under "Things to check". */
export const checks = computed<CheckItem[]>(() => [
  ...thingsToCheck(files.value, refusals.value, results.value),
  ...unreadPaths.value.map((path) => ({ path, note: NOT_ADDED })),
]);

/** The finished job, for as long as what it was run from is still what the screen shows. */
export const result = computed(() => {
  const done = finished.value;
  if (done === null || done.preview !== preview.value || done.off !== switchedOff.value || stale.value) return null;
  // A job cut short at the free limit gives way to the whole job once a licence is there.
  return done.held > 0 && licensed.value ? null : done;
});

/** Whether "Replace and download" was pressed for a job that needs a licence the visitor does not have. */
export const awaitingLicence = computed(
  () => askedToReplace.value && !licensed.value && changing.value.length > freeFileLimit,
);

let pool: EnginePool | undefined;
let running: AbortController | undefined;

/** Starts a run in place of whatever was running, and returns the signal that ends it. */
function begin(): AbortSignal {
  running?.abort();
  running = new AbortController();
  return running.signal;
}

/** Ends a run, unless another has begun since. */
function end(signal: AbortSignal): void {
  if (running?.signal !== signal) return;
  running = undefined;
  activity.value = null;
}

/** The engine's workers, once they have loaded. Without any, says so and gives none. */
async function loadedEngines(): Promise<Engine[]> {
  const engines = (await pool?.engines()) ?? [];
  if (engines.length === 0) problem.value = NOT_STARTED;
  return engines;
}

const isCrash = (error: unknown): boolean => errorCode(error) === 'worker-crashed';

/**
 * Brings back the settings of the last visit and starts the engine. Call it once the screen has
 * mounted; the function it returns undoes it.
 */
export function mountStore(): () => void {
  const kept = loadSettings();
  batch(() => {
    rules.value = withSpareRule(kept.rules.map((rule) => newRule(rule)));
    options.value = kept.options;
  });
  pool = startEnginePool();
  const stopSaving = effect(() => saveSettings({ rules: withoutSample(rules.value), options: options.value }));
  return () => {
    stopSaving();
    running?.abort();
    pool?.stop();
    pool = undefined;
  };
}

function refusalFrom(report: FileReport): Note {
  const issue = report.issues.find(({ severity }) => severity === 'error');
  if (issue !== undefined) return issue.code === 'not-office-file' ? NOT_OFFICE : issue;
  if (report.kind === null) return NOT_OFFICE;
  return { severity: 'error', message: `Inside, this is ${INSIDE[report.kind]}; rename it and add it again.` };
}

/** Why a file is not taken, going by its name: the reason that stands until the engine has read the file. */
const refusalByName = ({ file }: JobFile): Note => legacyFormatIssue(file.name) ?? NOT_OFFICE;

/** Has the engine look inside each file the tool does not take: one may be a Word file under another name, say. */
async function explainRefusals(strangers: readonly JobFile[]): Promise<void> {
  const engines = (await pool?.engines()) ?? [];
  if (engines.length === 0) return;
  const reports = await mapConcurrent(
    strangers,
    (file, _index, slot) => engines[slot].scan(file.file, file.file.name, [], defaultOptions),
    { limit: engines.length },
  );
  const listed = new Set(files.value);
  const notes = new Map(refusals.value);
  strangers.forEach((file, index) => {
    const report = reports[index];
    if (listed.has(file) && report.status === 'fulfilled') notes.set(file.id, refusalFrom(report.value));
  });
  refusals.value = notes;
}

/** The files of the sample, once it was asked for. They are told from the visitor's own by being these very objects. */
let sampleFiles: ReadonlySet<File> = new Set();

/**
 * Says which files are the sample's, before `addFiles` gets them like any others, and fills an empty
 * list with the changes they are for. A list with anything in it stays as it is.
 */
export function takeSample(arriving: readonly File[]): void {
  sampleFiles = new Set(arriving);
  rules.value = withSample(rules.value, SAMPLE_CHANGES);
}

/**
 * Lists what the visitor added. `unread` are paths of dropped items the browser could not read. The
 * visitor's first own files end a job of sample files, with the changes that came with those.
 */
export function addFiles(added: readonly IntakeFile[], unread: readonly string[] = []): void {
  const ownInPlaceOfSample = replacesSample(files.value, added, sampleFiles);
  const before = ownInPlaceOfSample ? [] : files.value;
  const next = withAdded(before, added);
  const strangers = next.slice(before.length).filter((file) => file.kind === null);
  batch(() => {
    if (ownInPlaceOfSample) startOver();
    files.value = next;
    refusals.value = new Map([...refusals.value, ...strangers.map((file) => [file.id, refusalByName(file)] as const)]);
    unreadPaths.value = [...new Set([...unreadPaths.value, ...unread])];
  });
  if (strangers.length > 0) void explainRefusals(strangers);
}

/** Stops what is under way. A preview keeps the files it had already checked. */
export function cancel(): void {
  if (running === undefined) return;
  running.abort();
  running = undefined;
  pool?.restart();
  activity.value = null;
}

/** Empties the job. The list of changes and the options stay, but for changes that came with the sample files. */
export function startOver(): void {
  cancel();
  batch(() => {
    setRules(withoutSample(rules.value));
    files.value = [];
    refusals.value = new Map();
    unreadPaths.value = [];
    preview.value = null;
    switchedOff.value = new Map();
    finished.value = null;
    problem.value = null;
    savedTo.value = null;
    askedToReplace.value = false;
    includeUnchanged.value = false;
    ruleFilter.value = new Set();
    onlyWithMatches.value = false;
    collapsed.value = new Set();
  });
}

function setRules(next: readonly RuleDraft[]): void {
  rules.value = withSpareRule(next);
}

export function editRule(id: number, change: Partial<Rule>): void {
  setRules(rules.value.map((rule) => (rule.id === id ? edited(rule, change) : rule)));
}

export function removeRule(id: number): void {
  setRules(rules.value.filter((rule) => rule.id !== id));
}

/** Adds a blank rule at the end and returns its id, so that the screen can put the cursor in it. */
export function addRule(): number {
  const rule = newRule();
  rules.value = [...rules.value, rule];
  return rule.id;
}

export function clearRules(): void {
  batch(() => {
    setRules([]);
    pasteLeftOut.value = 0;
  });
}

/** Takes text pasted into the Find field of rule `id`, where [start, end) of the field was selected. */
export function pasteRules(id: number, selection: { start: number; end: number }, text: string): void {
  const index = rules.value.findIndex((rule) => rule.id === id);
  const pasted = pasteIntoFind(rules.value, index, selection, text);
  batch(() => {
    setRules(pasted.rules);
    pasteLeftOut.value = pasted.leftOut;
  });
}

export function setOption(name: keyof EngineOptions, value: boolean): void {
  options.value = { ...options.value, [name]: value };
}

/** Switches the given matches of one file on or off. */
export function switchMatches(fileId: number, matchIds: readonly number[], on: boolean): void {
  switchedOff.value = withSwitched(switchedOff.value, fileId, matchIds, on);
}

/** Narrows the preview to one more rule's matches, or takes that rule out of the narrowing again. */
export function toggleRuleFilter(rule: number): void {
  const next = new Set(ruleFilter.value);
  if (!next.delete(rule)) next.add(rule);
  ruleFilter.value = next;
}

export function toggleCollapsed(fileId: number): void {
  const next = new Set(collapsed.value);
  if (!next.delete(fileId)) next.add(fileId);
  collapsed.value = next;
}

/** Folds every file's matches away, or opens them all again. */
export function setAllCollapsed(folded: boolean): void {
  collapsed.value = new Set(folded ? files.value.map((file) => file.id) : []);
}

async function check(engines: Engine[], slot: number, file: JobFile, current: Preview): Promise<FileResult> {
  try {
    const { matches, issues } = await engines[slot].scan(file.file, file.file.name, current.rules, current.options);
    return { matches, notes: issues };
  } catch (error) {
    // The files still to come need a worker that is alive.
    if (isCrash(error) && pool !== undefined) engines[slot] = pool.replace(engines[slot]);
    return { matches: [], notes: [NOT_READ] };
  }
}

/**
 * Checks the files against the rules and options as they are now. When only files were added
 * since the last preview, what is known about the others is kept and only the new ones are read.
 */
export async function previewChanges(): Promise<void> {
  const key = ruleKey.value;
  const earlier = preview.value?.key === key ? preview.value.results : undefined;
  const gathered = new Map(earlier);
  const todo = officeFiles.value.filter((file) => !gathered.has(file.id));
  const current: Preview = { key, rules: usable.value.rules, options: options.value, results: gathered };
  const signal = begin();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const publish = (): void => {
    clearTimeout(timer);
    timer = undefined;
    preview.value = { ...current, results: new Map(gathered) };
  };
  // Cancelling keeps what has been found so far, and nothing that arrives afterwards.
  signal.addEventListener('abort', publish, { once: true });

  batch(() => {
    problem.value = null;
    savedTo.value = null;
    askedToReplace.value = false;
    if (earlier === undefined) {
      switchedOff.value = new Map();
      ruleFilter.value = new Set();
      collapsed.value = new Set();
    }
    activity.value = { name: 'checking', done: 0, total: todo.length };
    publish();
  });

  try {
    const engines = await loadedEngines();
    if (engines.length === 0) return;
    let done = 0;
    await mapConcurrent(
      todo,
      async (file, _index, slot) => {
        const found = await check(engines, slot, file, current);
        if (signal.aborted) return;
        gathered.set(file.id, found);
        done += 1;
        activity.value = { name: 'checking', done, total: todo.length };
        timer ??= setTimeout(publish, PUBLISH_EVERY_MS);
      },
      { limit: engines.length, signal },
    );
    publish();
  } catch {
    // Only a cancelled run ends up here, and the listener above has published what it had.
  } finally {
    signal.removeEventListener('abort', publish);
    end(signal);
  }
}

interface Written {
  output: Blob;
  result: FileResult;
}

async function write(
  engines: Engine[],
  slot: number,
  file: JobFile,
  current: Preview,
  off: ReadonlySet<number> | undefined,
): Promise<Written | undefined> {
  try {
    const { matches, issues, output } = await engines[slot].apply(
      file.file,
      file.file.name,
      current.rules,
      current.options,
      off,
    );
    return output === null ? undefined : { output, result: { matches, notes: issues } };
  } catch (error) {
    if (isCrash(error) && pool !== undefined) engines[slot] = pool.replace(engines[slot]);
    return undefined;
  }
}

const bundle = (done: Pick<Finished, 'listed' | 'outputs' | 'reports'>, withUnchanged: boolean): OutputFile[] =>
  bundleOf(
    done.listed.map((file) => ({ path: file.path, original: file.file, changed: done.outputs.get(file.id) })),
    done.reports,
    withUnchanged,
  );

/** Writes the changes into `now`, leaves `held` for a licence, and hands over the archive. */
async function replaceIn(now: readonly JobFile[], held: readonly JobFile[]): Promise<void> {
  const current = preview.value;
  if (current === null) return;
  const off = switchedOff.value;
  const listed = files.value;
  const signal = begin();
  batch(() => {
    problem.value = null;
    savedTo.value = null;
    askedToReplace.value = false;
    finished.value = null;
    activity.value = { name: 'replacing', done: 0, total: now.length };
  });

  try {
    const engines = await loadedEngines();
    if (engines.length === 0) return;
    const written = new Map<number, Written>();
    const failed = new Set<JobFile>();
    let done = 0;
    await mapConcurrent(
      now,
      async (file, _index, slot) => {
        const outcome = await write(engines, slot, file, current, off.get(file.id));
        if (signal.aborted) return;
        if (outcome === undefined) failed.add(file);
        else written.set(file.id, outcome);
        done += 1;
        activity.value = { name: 'replacing', done, total: now.length };
      },
      { limit: engines.length, signal },
    );

    activity.value = { name: 'packing' };
    const waiting = new Set(held);
    const leftOut = (file: JobFile): string | undefined =>
      waiting.has(file) ? HELD : failed.has(file) ? NOT_WRITTEN : undefined;
    const fates: FileFate[] = [
      ...listed.map((file) => ({
        path: file.path,
        refusal: refusals.value.get(file.id),
        result: current.results.get(file.id),
        off: off.get(file.id),
        applied: written.get(file.id)?.result,
        leftOut: leftOut(file),
      })),
      ...unreadPaths.value.map((path) => ({ path, refusal: NOT_ADDED })),
    ];
    const outcomes = fates.map(outcomeOf);
    const changes = changeRows(outcomes);
    const reports = await engines[0].reports(changes, notChangedRows(outcomes));
    const outputs = new Map([...written].map(([id, { output }]) => [id, output]));
    const entries = bundle({ listed, outputs, reports }, includeUnchanged.value);
    const zip = await engines[0].zip(entries);
    if (signal.aborted) return;

    finished.value = {
      preview: current,
      off,
      listed,
      outputs,
      reports,
      replacements: changes.length,
      held: held.length,
      failed: [...failed].map((file) => file.path),
      entries,
      zip,
    };
    saveBlob(zip, ZIP_NAME);
  } catch {
    if (!signal.aborted) problem.value = STOPPED;
  } finally {
    end(signal);
  }
}

/**
 * Runs the job the preview shows. A job over the free limit without a licence is not started:
 * `awaitingLicence` turns true instead, and the screen says what the choices are.
 */
export function replaceAll(): void {
  const { now, held } = atFreeLimit(changing.value, freeFileLimit, licensed.value);
  if (held.length > 0) askedToReplace.value = true;
  else void replaceIn(now, held);
}

/** Runs the job as far as the free limit goes, so that the result can be looked at before buying. */
export function replaceFirstFiles(): void {
  const { now, held } = atFreeLimit(changing.value, freeFileLimit, false);
  void replaceIn(now, held);
}

/** Changes whether the download holds the unchanged files too, and rebuilds a finished job's archive to match. */
export async function setIncludeUnchanged(include: boolean): Promise<void> {
  includeUnchanged.value = include;
  const done = result.value;
  if (done === null) return;
  const signal = begin();
  batch(() => {
    problem.value = null;
    savedTo.value = null;
    activity.value = { name: 'packing' };
  });
  try {
    const engines = await loadedEngines();
    if (engines.length === 0) return;
    const entries = bundle(done, include);
    const zip = await engines[0].zip(entries);
    if (!signal.aborted) finished.value = { ...done, entries, zip };
  } catch {
    if (!signal.aborted) problem.value = STOPPED;
  } finally {
    end(signal);
  }
}

/** Downloads the finished job's archive again. */
export function downloadZip(): void {
  const done = result.value;
  if (done !== null) saveBlob(done.zip, ZIP_NAME);
}

/**
 * Writes the finished job's files into a folder the visitor picks. Call it from the click itself:
 * the browser shows its folder dialog only then.
 */
export async function saveInFolder(): Promise<void> {
  const done = result.value;
  if (done === null) return;
  batch(() => {
    problem.value = null;
    savedTo.value = null;
  });
  try {
    const folder = await pickSaveFolder();
    if (folder === null) return;
    const count = await saveToFolder(folder, done.entries);
    savedTo.value = { folder: folder.name, count };
  } catch {
    problem.value = NOT_SAVED;
  }
}

/**
 * Runs the engine on corpus files and records, for each one, what it reported and which of the
 * checks that need nothing but the engine failed. run.ts starts it, and starts it again past a
 * file that kills it or hangs it.
 *
 *   tsx engine-worker.ts <run folder> <first index>
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { openZip } from '@odt/zip';
import { compileRules, findMatches } from '../../src/core/matcher';
import { apply, scan } from '../../src/index';
import type { ApplyResult, FileIssue, FileReport, Match } from '../../src/types';
import { CORPUS_ROOT, loadRuleSets, type CorpusFile, type RuleSet } from './files';

/** Issues kept for each file; a workbook can report thousands. */
const MOST_ISSUES = 2000;

interface Failure {
  check: string;
  detail: string;
}

interface Timing {
  wallMs: number;
  /** Processor time of the whole process, which a busy machine does not stretch. */
  cpuMs: number;
}

/** What the engine made of one file. One line of engine.jsonl. */
interface EngineRecord {
  path: string;
  key: string;
  bytes: number;
  kind: string | null;
  entries: number;
  /** The largest part by inflated size, when the file opens as a zip. */
  largestPart: { name: string; bytes: number } | null;
  scan: Timing | null;
  apply: Timing | null;
  matches: number;
  applied: number;
  byRule: number[];
  byPlace: Record<string, number>;
  mixedFormatting: number;
  issues: FileIssue[];
  issuesOmitted: number;
  /** Parts with a match that each run wrote: with nothing excluded, with half excluded, under the alternate rules. */
  changed: string[];
  changedHalf: string[];
  changedAlternate: string[];
  outputs: { full: boolean; half: boolean; alternate: boolean };
  alternateMatches: number;
  failures: Failure[];
}

const { main, alternate } = loadRuleSets();
const echoes = selfMatches(main);

/**
 * How many matches of itself each rule's replacement holds: such a rule finds its own output
 * again. Throws when a replacement holds a match of another rule, because the checks that scan an
 * output count on each remaining match being one that was left out.
 */
function selfMatches(set: RuleSet): number[] {
  const compiled = compileRules(set.rules, set.options);
  return set.rules.map((rule, index) => {
    // What a regular-expression rule writes depends on the match; this stands for a typical one.
    const written = rule.regex ? rule.replace.replace('$1', '2024') : rule.replace;
    let own = 0;
    for (const text of [written, written.toUpperCase(), written.replaceAll("'", '\u2019')]) {
      const found = findMatches(compiled, text);
      const foreign = found.find((match) => match.rule !== index);
      if (foreign !== undefined) {
        throw new Error(`The replacement of rule ${index} holds a match of rule ${foreign.rule}.`);
      }
      own = Math.max(own, found.length);
    }
    if (own > 1) throw new Error(`The replacement of rule ${index} holds itself ${own} times.`);
    return own;
  });
}

async function timed<T>(run: () => Promise<T>): Promise<[T, Timing]> {
  const cpu = process.cpuUsage();
  const wall = performance.now();
  const value = await run();
  const used = process.cpuUsage(cpu);
  return [value, { wallMs: performance.now() - wall, cpuMs: (used.user + used.system) / 1000 }];
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const stack = (error.stack ?? '').split('\n').slice(1, 4).join(' | ');
  return `${error.name}: ${error.message} ${stack}`;
}

/** Says where two match lists first differ; null when they are the same. */
function firstDifference(expected: readonly Match[], actual: readonly Match[]): string | null {
  if (expected.length !== actual.length) return `${expected.length} matches against ${actual.length}`;
  for (let index = 0; index < expected.length; index++) {
    const a = JSON.stringify(expected[index]);
    const b = JSON.stringify(actual[index]);
    if (a !== b) return `match ${index}: ${a} against ${b}`;
  }
  return null;
}

/** A fixed half of the ids, mixed rather than alternating so that neighbours fall on both sides. */
function leftOut(id: number): boolean {
  return ((Math.imul(id + 1, 0x9e3779b1) >>> 15) & 1) === 1;
}

function partsOf(matches: readonly Match[]): string[] {
  return [...new Set(matches.map((match) => match.part))].sort();
}

/**
 * Compares what apply reported with what scan promised. A part that apply could not write is
 * reported once, as its own failure, and the matches of the other parts must still be the same.
 */
function compareWithScan(
  label: string,
  scanned: FileReport,
  result: ApplyResult,
  included: (id: number) => boolean,
  failures: Failure[],
): void {
  const promised = new Set(scanned.issues.map((issue) => JSON.stringify(issue)));
  const extra = result.issues.filter((issue) => !promised.has(JSON.stringify(issue)));
  const dropped = new Set<string>();
  for (const issue of extra) {
    if (issue.code === 'part-unreadable' && issue.part !== undefined) dropped.add(issue.part);
  }
  let matches = scanned.matches;
  if (dropped.size > 0) {
    const lost = scanned.matches.filter((match) => dropped.has(match.part)).length;
    failures.push({ check: 'apply-drops-part', detail: `${label}: ${[...dropped].join(', ')} (${lost} matches scan reported)` });
    matches = scanned.matches.filter((match) => !dropped.has(match.part));
  }
  const rewriteFailed = extra.some((issue) => issue.code === 'damaged');
  if (rewriteFailed) failures.push({ check: 'apply-cannot-write', detail: `${label}: the file opened but could not be written` });
  if (extra.some((issue) => issue.code !== 'part-unreadable' && issue.code !== 'damaged')) {
    failures.push({ check: 'scan-apply-differ', detail: `${label}: apply reports issues scan did not` });
  }
  const difference = firstDifference(matches, result.matches);
  if (difference !== null) failures.push({ check: 'scan-apply-differ', detail: `${label}: ${difference}` });
  const expected = rewriteFailed ? 0 : matches.filter((match) => included(match.id)).length;
  if (result.applied !== expected) {
    failures.push({ check: 'applied-count', detail: `${label}: applied ${result.applied}, expected ${expected}` });
  }
  if ((result.output !== null) !== expected > 0) {
    failures.push({ check: 'output-presence', detail: `${label}: ${result.output === null ? 'no output' : 'an output'} with ${expected} to apply` });
  }
}

/**
 * A text that had a space at its edge after the first half was written keeps xml:space="preserve"
 * when the second half takes the space away. The attribute is then idle, and the one difference
 * between the two ways to the same document that is allowed.
 */
const PRESERVE = / xml:space="preserve"/g;

/** The entries of two archives that differ; null when the archives hold the same. */
async function differingEntries(a: Blob, b: Blob): Promise<string[] | null> {
  const [first, second] = await Promise.all([openZip(a), openZip(b)]);
  const decoder = new TextDecoder();
  const differing: string[] = [];
  if (first.entries.length !== second.entries.length) differing.push('(entry count)');
  for (const [index, entry] of first.entries.entries()) {
    const other = second.entries[index];
    if (other === undefined) break;
    if (other.name !== entry.name) {
      differing.push(entry.name);
    } else if (other.size !== entry.size || other.crc32 !== entry.crc32) {
      const [one, two] = await Promise.all([first.read(entry), second.read(other)]);
      if (decoder.decode(one).replace(PRESERVE, '') !== decoder.decode(two).replace(PRESERVE, '')) differing.push(entry.name);
    }
  }
  return differing.length === 0 ? null : differing;
}

/**
 * Applies what the half run left out to that run's output and checks the result is the full
 * output: the two halves are then exactly the two halves, whichever goes first.
 */
async function checkHalfThenRest(
  name: string,
  scanned: FileReport,
  full: Blob,
  half: Blob,
  failures: Failure[],
): Promise<void> {
  const remaining = await scan(half, name, main.rules, main.options);
  const done = new Set<number>();
  for (const rule of main.rules.keys()) {
    const before = scanned.matches.filter((match) => match.rule === rule);
    const after = remaining.matches.filter((match) => match.rule === rule);
    // A rule that finds its own output finds every one of its matches again, replaced or not.
    const expected = echoes[rule] === 1 ? before.length : before.filter((match) => leftOut(match.id)).length;
    if (after.length !== expected) {
      failures.push({ check: 'half-remaining', detail: `rule ${rule}: ${after.length} matches left in the half output, expected ${expected}` });
      return;
    }
    if (echoes[rule] !== 1) continue;
    before.forEach((match, index) => {
      if (!leftOut(match.id)) done.add(after[index].id);
    });
  }
  const second = await apply(half, name, main.rules, main.options, done);
  const differing = await differingEntries(full, second.output ?? half);
  if (differing !== null) {
    failures.push({ check: 'half-then-rest-differs', detail: differing.slice(0, 6).join(', ') });
  }
}

/** Scans the full output: nothing may be left of a rule, except one match for each replacement that holds its own phrase. */
async function checkRescan(name: string, scanned: FileReport, full: Blob, failures: Failure[]): Promise<void> {
  const again = await scan(full, name, main.rules, main.options);
  for (const rule of main.rules.keys()) {
    const left = again.matches.filter((match) => match.rule === rule);
    const expected = echoes[rule] * scanned.matches.filter((match) => match.rule === rule).length;
    if (left.length === expected) continue;
    const samples = left.slice(0, 3).map((match) => `${match.part} ${match.where.label}: ${match.before}[${match.found}]${match.after}`);
    failures.push({ check: 'rescan-remaining', detail: `rule ${rule}: ${left.length} left, expected ${expected}; ${samples.join(' || ')}` });
  }
}

async function save(folder: string, file: CorpusFile, output: Blob | null): Promise<boolean> {
  if (output === null) return false;
  const path = join(folder, `${file.key}${extname(file.path).toLowerCase()}`);
  writeFileSync(path, new Uint8Array(await output.arrayBuffer()));
  return true;
}

async function checkFile(file: CorpusFile, runFolder: string): Promise<EngineRecord> {
  const name = basename(file.path);
  const blob = new Blob([readFileSync(join(CORPUS_ROOT, file.path))]);
  const record: EngineRecord = {
    path: file.path,
    key: file.key,
    bytes: file.bytes,
    kind: null,
    entries: 0,
    largestPart: null,
    scan: null,
    apply: null,
    matches: 0,
    applied: 0,
    byRule: main.rules.map(() => 0),
    byPlace: {},
    mixedFormatting: 0,
    issues: [],
    issuesOmitted: 0,
    changed: [],
    changedHalf: [],
    changedAlternate: [],
    outputs: { full: false, half: false, alternate: false },
    alternateMatches: 0,
    failures: [],
  };
  const { failures } = record;

  try {
    const { entries } = await openZip(blob);
    record.entries = entries.length;
    for (const entry of entries) {
      if (record.largestPart === null || entry.size > record.largestPart.bytes) {
        record.largestPart = { name: entry.name, bytes: entry.size };
      }
    }
  } catch {
    // Not an archive: the engine says so below.
  }

  let scanned: FileReport;
  let full: ApplyResult;
  try {
    [scanned, record.scan] = await timed(() => scan(blob, name, main.rules, main.options));
    [full, record.apply] = await timed(() => apply(blob, name, main.rules, main.options));
  } catch (error) {
    failures.push({ check: 'throws', detail: describe(error) });
    return record;
  }
  record.kind = scanned.kind;
  record.matches = scanned.matches.length;
  record.applied = full.applied;
  for (const match of scanned.matches) {
    record.byRule[match.rule] += 1;
    record.byPlace[match.where.kind] = (record.byPlace[match.where.kind] ?? 0) + 1;
    if (match.mixedFormatting) record.mixedFormatting += 1;
  }
  record.issues = full.issues.slice(0, MOST_ISSUES);
  record.issuesOmitted = full.issues.length - record.issues.length;
  if (new Set(scanned.matches.map((match) => match.id)).size !== scanned.matches.length) {
    failures.push({ check: 'ids-repeat', detail: 'two matches share an id' });
  }
  compareWithScan('everything', scanned, full, () => true, failures);
  record.changed = partsOf(full.matches);
  record.outputs.full = await save(join(runFolder, 'out'), file, full.output);

  try {
    const everyId = new Set(scanned.matches.map((match) => match.id));
    const none = await apply(blob, name, main.rules, main.options, everyId);
    compareWithScan('all excluded', scanned, none, () => false, failures);

    const excluded = new Set(scanned.matches.filter((match) => leftOut(match.id)).map((match) => match.id));
    const half = await apply(blob, name, main.rules, main.options, excluded);
    compareWithScan('half excluded', scanned, half, (id) => !excluded.has(id), failures);
    record.changedHalf = partsOf(half.matches.filter((match) => !excluded.has(match.id)));
    record.outputs.half = await save(join(runFolder, 'half'), file, half.output);

    if (failures.length === 0 && full.output !== null) {
      if (half.output !== null) await checkHalfThenRest(name, scanned, full.output, half.output, failures);
      await checkRescan(name, scanned, full.output, failures);
    }
  } catch (error) {
    failures.push({ check: 'throws', detail: describe(error) });
  }

  try {
    const scannedAlternate = await scan(blob, name, alternate.rules, alternate.options);
    const applied = await apply(blob, name, alternate.rules, alternate.options);
    compareWithScan('alternate rules', scannedAlternate, applied, () => true, failures);
    record.alternateMatches = scannedAlternate.matches.length;
    record.changedAlternate = partsOf(applied.matches);
    record.outputs.alternate = await save(join(runFolder, 'alt'), file, applied.output);
  } catch (error) {
    failures.push({ check: 'throws', detail: `alternate rules: ${describe(error)}` });
  }
  return record;
}

const [runFolder, first] = process.argv.slice(2);
const files = readFileSync(join(runFolder, 'files.tsv'), 'utf8')
  .split('\n')
  .filter((line) => line !== '')
  .map((line): CorpusFile => {
    const [key, bytes, path] = line.split('\t');
    return { key, bytes: Number(bytes), path };
  });

for (let index = Number(first); index < files.length; index++) {
  // run.ts times each file from this line, and blames the file named here when the process dies.
  process.stdout.write(`start ${index}\n`);
  const record = await checkFile(files[index], runFolder);
  appendFileSync(join(runFolder, 'engine.jsonl'), `${JSON.stringify(record)}\n`);
}

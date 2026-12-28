import type { EmployeeList, FileNameFault, FileNamePreview, FileNamesRequest } from './api';
import { pagesByEmployee } from './assignment';
import { cell, checkColumn, readRoster } from './roster';

/** A piece of a file-name pattern: literal text, or the column (or the period) to fill in. */
export type Part = { text: string } | { column: number } | 'period';

const EXTENSION = '.pdf';
/** Refused by Windows in a file name; "/" and ":" also by macOS. Control characters by both. */
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
/** Windows keeps these names for devices, with any extension: "CON.pdf" cannot be created. */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
/**
 * A name may take 255 bytes on macOS and Linux and 255 UTF-16 units on Windows. This leaves room
 * for the extension, a number added to tell namesakes apart, and the folder the ZIP is unpacked in.
 */
const STEM_BYTES = 180;
/** What parts one word of a name from the next, as the pattern may have it: the dashes too. A run of these counts as one. */
const SEPARATORS = /([\s_.\u2013\u2014-]+)/;
/** The pairs of brackets that can stand round a field: what opens each, by what closes it. */
const BRACKETS = new Map([[')', '('], [']', '[']]);
/** A piece of literal text is one run of separators, one bracket, or what lies between them. */
const PIECES = /([\s_.\u2013\u2014-]+|[()[\]])/;

const simplify = (heading: string): string => heading.trim().replace(/\s+/g, ' ').toLowerCase();

/** What a field stands for: a column, the pay period, or nothing this list has. */
function fieldTarget(field: string, list: EmployeeList): number | 'period' | undefined {
  const wanted = simplify(field);
  if (wanted === 'period') return 'period';
  const mapped = wanted === 'name' ? list.nameColumn : wanted === 'id' ? list.idColumn : undefined;
  if (mapped !== undefined || wanted === '') return mapped;
  const byHeading = list.headers.findIndex((heading) => simplify(heading) === wanted);
  return byHeading === -1 ? undefined : byHeading;
}

/**
 * Reads a pattern such as `{name}_{period}.pdf` against the list: its parts, or what is wrong
 * with it. `passwordColumn` is the column a name must not show, when the files are locked.
 */
export function readPattern(
  pattern: string,
  list: EmployeeList,
  passwordColumn: number | undefined,
): { fault: null; parts: Part[] } | { fault: FileNameFault } {
  const stem = pattern.toLowerCase().endsWith(EXTENSION) ? pattern.slice(0, -EXTENSION.length) : pattern;
  const parts: Part[] = [];
  let at = 0;
  while (at < stem.length) {
    const open = stem.indexOf('{', at);
    if (open === -1) break;
    const close = stem.indexOf('}', open);
    if (close === -1) {
      return { fault: { kind: 'unclosed', message: 'The file name has a "{" without its closing "}".' } };
    }
    if (open > at) parts.push({ text: stem.slice(at, open) });
    const field = stem.slice(open + 1, close);
    const target = fieldTarget(field, list);
    if (target === undefined) {
      const message =
        field.trim() === ''
          ? 'The file name has empty braces. Put a field between them, or take them out.'
          : `The file name uses {${field}}, which is not a column of the list.`;
      return { fault: { kind: 'unknown-field', field, message } };
    }
    if (target === passwordColumn) {
      const message = `The file name uses {${field}}, which is the password column: every file would carry its own password in its name.`;
      return { fault: { kind: 'password-field', field, message } };
    }
    parts.push(target === 'period' ? 'period' : { column: target });
    at = close + 1;
  }
  if (at < stem.length) parts.push({ text: stem.slice(at) });
  return { fault: null, parts };
}

/**
 * The fields a pattern can use with this list, without their braces, in the order to offer them:
 * name, id and period, then every other column by its heading.
 */
function patternFields(list: EmployeeList, passwordColumn: number | undefined): string[] {
  const fields: string[] = [];
  const worded = new Set<string>();
  const reached = new Set<number | 'period'>();
  for (const field of ['name', 'id', 'period', ...list.headers.map((heading) => heading.trim())]) {
    const wording = simplify(field);
    // A second heading of the same wording can never be meant: the first one answers to it.
    if (wording === '' || worded.has(wording) || /[{}]/.test(field)) continue;
    worded.add(wording);
    const target = fieldTarget(field, list);
    if (target === undefined || target === passwordColumn || reached.has(target)) continue;
    reached.add(target);
    fields.push(field);
  }
  return fields;
}

/**
 * The pieces of a pattern with null in place of every field that is empty in every file, and in place of
 * every pair of brackets that holds nothing but such fields and separators. A pair with a field in it that
 * says something, with other words or with no field at all stays as it was typed.
 */
function emptied(pieces: readonly Part[], isEmpty: (field: { column: number } | 'period') => boolean): (Part | null)[] {
  const found: (Part | null)[] = [];
  /** The literal text of a piece: '' for a field, and for what was taken out. */
  const textOf = (piece: Part | null): string => (piece !== null && piece !== 'period' && 'text' in piece ? piece.text : '');
  for (const piece of pieces) {
    if ((piece === 'period' || 'column' in piece) && isEmpty(piece)) {
      found.push(null);
      continue;
    }
    const opening = BRACKETS.get(textOf(piece));
    const at = opening === undefined ? -1 : found.findLastIndex((earlier) => textOf(earlier) === opening);
    const inside = at === -1 ? [] : found.slice(at + 1);
    if (inside.includes(null) && inside.every((part) => part === null || SEPARATORS.test(textOf(part)))) {
      found.splice(at, found.length - at, null);
    } else {
      found.push(piece);
    }
  }
  return found;
}

/**
 * The pattern without the fields that are empty in every file, as {period} is where there is no pay period.
 * Each goes with a separator beside it, so that it leaves none at either end of a name and no two running:
 * between two other parts the separator that stood before the second one stays. Brackets round nothing else
 * go with it, as one field would. A field that is empty in some files only, as a blank cell is, keeps its
 * place, its separators and its brackets.
 */
function withoutEmptyFields(parts: readonly Part[], isEmpty: (field: { column: number } | 'period') => boolean): Part[] {
  // What a file system refuses is written as a hyphen, and so is a separator too.
  const pieces = parts.flatMap((part): Part[] =>
    part !== 'period' && 'text' in part
      ? part.text.replace(FORBIDDEN, '-').split(PIECES).filter(Boolean).map((text) => ({ text }))
      : [part],
  );
  const kept: Part[] = [];
  /** The separators since the last part that was kept, and whether a field was left out among them. */
  let gap: Part[] = [];
  let leftOut = false;
  for (const piece of emptied(pieces, isEmpty)) {
    if (piece === null) {
      leftOut = true;
    } else if (piece !== 'period' && 'text' in piece && SEPARATORS.test(piece.text)) {
      gap.push(piece);
    } else {
      if (!leftOut) kept.push(...gap);
      else if (kept.length > 0) kept.push(...gap.slice(-1));
      kept.push(piece);
      gap = [];
      leftOut = false;
    }
  }
  return leftOut ? kept : [...kept, ...gap];
}

/**
 * The file name of each of `employees`, in the order given, which must be list order: namesakes
 * are numbered in the order their files are written.
 */
export function nameFiles(
  parts: readonly Part[],
  list: EmployeeList,
  period: string,
  employees: readonly number[],
): string[] {
  const written = withoutEmptyFields(parts, (field) =>
    field === 'period' ? joinWords(period) === '' : employees.every((employee) => cell(list, employee, field.column) === ''),
  );
  const taken = new Set<string>();
  return employees.map((employee) => {
    const filled = written
      .map((part) => {
        if (part === 'period') return joinWords(period);
        return 'text' in part ? part.text : joinWords(cell(list, employee, part.column));
      })
      .join('');
    const stem = safeStem(filled);
    // Windows and macOS treat names that differ only in case as the same file.
    let name = stem + EXTENSION;
    for (let copy = 2; taken.has(name.toLowerCase()); copy++) name = `${stem}_${copy}${EXTENSION}`;
    taken.add(name.toLowerCase());
    return name;
  });
}

/** A value inside a name reads as one word: "Ramesh Kumar" becomes "Ramesh_Kumar". */
function joinWords(value: string): string {
  return value.trim().replace(/\s+/g, '_');
}

/** Makes text usable as a file name, without its extension, on Windows and macOS. */
function safeStem(text: string): string {
  // NFC: macOS hands names back decomposed, and the two forms must not count as two files.
  let stem = text.normalize('NFC').replace(FORBIDDEN, '-');
  // Windows drops trailing dots and spaces; a leading dot hides the file on macOS.
  stem = stem.replace(/^[\s.]+|[\s.]+$/g, '');
  if (DEVICE_NAME.test(stem)) stem = `_${stem}`;
  if (stem === '') stem = 'payslip';

  const encoder = new TextEncoder();
  if (encoder.encode(stem).length > STEM_BYTES) {
    let short = '';
    let bytes = 0;
    for (const char of stem) {
      bytes += encoder.encode(char).length;
      if (bytes > STEM_BYTES) break;
      short += char;
    }
    stem = short.replace(/[\s.]+$/, '');
  }
  return stem;
}

/**
 * Says, before anything is built, what `buildPayslips` would name its files: the same reading of
 * the pattern, the same replacement of what a file system refuses, the same numbering of
 * namesakes. A pattern the build would reject comes back as `fault`, with the build's own
 * sentence, and without names.
 *
 * Every employee who has pages gets a name, also one whose payslip is then left out for want of
 * a usable password: nobody's file name depends on somebody else's password.
 *
 * Throws PayslipError 'invalid-list' or 'assignment-mismatch' as the build does.
 */
export function previewFileNames({ list, fileName, period, assignment, protection }: FileNamesRequest): FileNamePreview {
  const roster = readRoster(list);
  if (protection !== undefined) checkColumn(protection.passwordColumn, 'password');
  const fields = patternFields(list, protection?.passwordColumn);
  const reading = readPattern(fileName, list, protection?.passwordColumn);
  if (reading.fault !== null) return { fault: reading.fault, names: [], fields };

  const employees =
    assignment === undefined ? roster.employees : [...pagesByEmployee(assignment, list.rows.length).keys()];
  const names = nameFiles(reading.parts, list, period, employees);
  return { fault: null, names: employees.map((employee, index) => ({ employee, fileName: names[index] })), fields };
}

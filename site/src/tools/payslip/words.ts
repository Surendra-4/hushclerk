/** The sentences of the PayslipSplit screen that are built from counts, names and what went wrong. */
import { errorCode } from '@odt/app-kit';
import type { MatchReason, PayslipFile } from '@odt/payslip';
import type { FileNameFault } from '@odt/payslip/plan';
import { counted, formatCount } from '../../ui/format-count';
import type { PasswordProblem } from './passwords';

/** "A", "A and B", "A, B and C"; a long list is cut short: "A, B, C and 7 more". */
export function listed(names: readonly string[], atMost = 3): string {
  if (names.length <= 1) return names.join('');
  const shown = names.length > atMost ? names.slice(0, atMost) : names.slice(0, -1);
  const last = names.length > atMost ? `${formatCount(names.length - atMost)} more` : names[names.length - 1];
  return `${shown.join(', ')} and ${last}`;
}

export const NO_ENGINE = 'The tool could not start. Check your internet connection, reload this page and add your files again.';

const NOT_READ =
  'This file could not be read. It may have been moved, renamed or changed since you added it; add it again.';

export const STOPPED = 'Something went wrong and the work stopped. Nothing was downloaded; try again.';

const PDF_FAILURES: Readonly<Record<string, string>> = {
  'not-pdf': 'This file is not a PDF. Choose the PDF that holds the payslips.',
  'password-protected':
    'This PDF is protected with a password, so it cannot be read. Open it, save a copy without the password and add that copy.',
  damaged: 'This PDF is damaged and cannot be read. Export it from your payroll software again and add the new file.',
  unsupported:
    'The pages of this PDF share parts in a way that cannot be split safely. Print it to a new PDF from a PDF reader and add that.',
};

const LIST_FAILURES: Readonly<Record<string, string>> = {
  encrypted: 'This workbook is protected with a password. Save a copy without the password and add that copy.',
  'unsupported-format':
    'This kind of file cannot be read. Save the list as an Excel workbook (.xlsx) or a CSV file and add that.',
  corrupt: 'This workbook is damaged and cannot be read. Save it again from Excel and add the new file.',
};

/** Why a payroll PDF cannot be used, and what to do about it. */
export function pdfFailure(error: unknown): string {
  const code = errorCode(error);
  if (code === 'worker-crashed') return NO_ENGINE;
  return (code !== undefined && PDF_FAILURES[code]) || NOT_READ;
}

/** Why an employee list cannot be used, and what to do about it. */
export function listFailure(error: unknown): string {
  const code = errorCode(error);
  if (code === 'worker-crashed') return NO_ENGINE;
  return (code !== undefined && LIST_FAILURES[code]) || NOT_READ;
}

/** What to say of a PDF in which `textless` of `pages` pages are pictures. */
export function scannedSentence(textless: number, pages: number): string {
  if (textless === pages) {
    return 'This PDF is a scan: its pages are pictures of text, with no text in them that a computer can read, so the payslips cannot be found. Ask for the PDF as your payroll software saves it, not a scan of the printout.';
  }
  const are = textless === 1 ? 'is a picture' : 'are pictures';
  return `${counted(textless, 'page')} of ${formatCount(pages)} ${are} of text, as a scanned page is, and cannot be read. You place such a page yourself when you check the split.`;
}

/** How far a long piece of work has come: "120 of 300 pages". */
export function progressCount(done: number, total: number, one: string): string {
  return `${formatCount(done)} of ${counted(total, one)}`;
}

export const MATCHED_BY: Readonly<Record<MatchReason | 'by-hand', string>> = {
  'id-and-name': 'ID and name',
  id: 'ID',
  name: 'Name',
  continuation: 'Follows a payslip',
  'by-hand': 'By you',
};

/** What the engine finds wrong with a file-name pattern, in the screen's words, and how to put it right. */
export function patternFaultSentence(fault: FileNameFault): string {
  switch (fault.kind) {
    case 'unclosed':
      return 'A “{” in the pattern has no closing “}”.';
    case 'unknown-field':
      return fault.field.trim() === ''
        ? 'The pattern has empty braces. Put a field between them, or remove them.'
        : `{${fault.field}} is not a column of the list. Use one of the fields below.`;
    case 'password-field':
      return `{${fault.field}} is the password column. A file must not carry its own password in its name.`;
  }
}

/** Why an employee's password cannot lock their payslip, and what to do. The password itself is never said. */
export function unusablePasswordSentence(who: string, reason: PasswordProblem): string {
  switch (reason) {
    case 'too-long':
      return `The password for ${who} is longer than 127 characters, which is more than the strongest setting takes. Shorten it.`;
    case 'characters':
      return `The password for ${who} has characters that some PDF readers cannot read. Use letters, digits and common symbols only.`;
  }
}

/** What a finished split wrote: "300 payslips, 298 locked". */
export function writtenSentence(files: readonly PayslipFile[], lockingAsked: boolean): string {
  const payslips = counted(files.length, 'payslip');
  const locked = files.filter((file) => file.protected).length;
  if (locked === 0) return lockingAsked ? `${payslips}, not locked` : payslips;
  return locked === files.length ? `${payslips}, all locked` : `${payslips}, ${formatCount(locked)} locked`;
}

/** The name of the download: "payslips_Nov2026.zip". */
export function zipName(period: string): string {
  const stem = period
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  return stem === '' ? 'payslips.zip' : `payslips_${stem}.zip`;
}

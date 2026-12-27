/** The sentences of the PayslipSplit screen that are built from counts, names and what went wrong. */
import { errorCode } from '@odt/app-kit';
import type { JobFile, MatchReason, PayslipErrorCode, PayslipFile } from '@odt/payslip';
import { namePages, placeOf } from '@odt/payslip/plan';
import type { FileNameFault, PayPeriod } from '@odt/payslip/plan';
import { counted, formatCount, listed } from '../../ui/format-count';
import { emptyFile, NOT_STARTED, unreadable } from '../../ui/problem';
import type { Problem } from '../../ui/problem';
import type { Sample } from '../../ui/sample';
import type { PasswordProblem } from './passwords';
import type { PdfJob } from './pdfs';

/** For a visitor without a payroll at hand: the PDF, and the employee list that goes with it. */
export const SAMPLE: Sample = {
  label: 'Try a sample payroll',
  files: ['Sample payroll.pdf', 'Sample employee list.xlsx'],
};

export const STOPPED: Problem = {
  message: 'The work stopped before it was finished.',
  advice: 'Nothing was downloaded. Try again.',
};

/**
 * Why a PDF cannot be used: what the engine says of it, or one of these.
 * - 'scan': every page is a picture.
 * - 'empty': there is nothing in the file.
 * - 'no-pages': it is a PDF, with no pages in it.
 * - 'not-started': the tool itself did not load.
 * - 'unreadable': the browser could not read the file.
 */
export type PdfFault =
  | Extract<PayslipErrorCode, 'not-pdf' | 'damaged' | 'password-protected' | 'unsupported' | 'changed-file'>
  | 'scan'
  | 'empty'
  | 'no-pages'
  | 'not-started'
  | 'unreadable';

/** What is wrong with a PDF, from the error that reading it ended with, or the engine's code for what stopped its split. */
export function pdfFault(error: unknown): PdfFault {
  const code = typeof error === 'string' ? error : errorCode(error);
  switch (code) {
    case 'not-pdf':
    case 'damaged':
    case 'password-protected':
    case 'unsupported':
    case 'changed-file':
      return code;
    case 'worker-crashed':
      return 'not-started';
    default:
      return 'unreadable';
  }
}

/** Why the PDFs called `names`, which have the same fault, cannot be used, and what to do about it. */
export function pdfProblem(fault: PdfFault, names: readonly string[]): Problem {
  const one = names.length === 1;
  const these = `${listed(names)} ${one ? 'is' : 'are'}`;
  switch (fault) {
    case 'not-pdf':
      return one
        ? { message: `${these} not a PDF.`, advice: 'Add the PDF that holds the payslips.' }
        : { message: `${these} not PDFs.`, advice: 'Add the PDFs that hold the payslips.' };
    case 'password-protected':
      return {
        message: `${these} protected with a password.`,
        advice: one
          ? 'It cannot be read like that. Open it, save a copy without the password and add that copy.'
          : 'They cannot be read like that. Open each one, save a copy without the password and add that copy.',
      };
    case 'damaged':
      return {
        message: `${these} damaged and cannot be read.`,
        advice: `Export ${one ? 'it' : 'them'} from your payroll software again and add the new ${one ? 'file' : 'files'}.`,
      };
    case 'unsupported':
      return {
        message: `${listed(names)} cannot be split safely.`,
        advice: one
          ? 'Its pages share parts that cannot be taken apart. Print it to a new PDF from a PDF reader and add that.'
          : 'Their pages share parts that cannot be taken apart. Print each one to a new PDF from a PDF reader and add that.',
      };
    case 'scan':
      return {
        message: one ? `${these} a scan.` : `${these} scans.`,
        advice: one
          ? 'Its pages are pictures of text, with no text in them that a computer can read, so the payslips cannot be found. Ask for the PDF as your payroll software saves it, not a scan of the printout.'
          : 'Their pages are pictures of text, with no text in them that a computer can read, so the payslips cannot be found. Ask for the PDFs as your payroll software saves them, not scans of the printouts.',
      };
    case 'empty':
      return one
        ? emptyFile(names[0])
        : {
            message: `${these} empty.`,
            advice: 'There is nothing in them to read. If they were downloaded or copied, check that the copies finished.',
          };
    case 'no-pages':
      return {
        message: `${listed(names)} ${one ? 'has' : 'have'} no pages.`,
        advice: `Export ${one ? 'it' : 'them'} from your payroll software again and add the new ${one ? 'file' : 'files'}.`,
      };
    case 'changed-file':
      return {
        message: `${listed(names)} ${one ? 'was changed, moved or deleted after it was' : 'were changed, moved or deleted after they were'} added.`,
        advice: `Add ${one ? 'it' : 'them'} again, then find the payslips again.`,
      };
    case 'not-started':
      return NOT_STARTED;
    case 'unreadable':
      return unreadable(names);
  }
}

/** For a split that stopped at the PDF called `name`, for a reason that nobody foresaw. */
export const notSplit = (name: string): Problem => ({
  message: `${name} could not be split.`,
  advice: 'Nothing was downloaded. Try again. If it stops here once more, export this PDF again under the same name and add it: it takes the place of this one.',
});

/** Why a PDF cannot be used, where the job goes on with `used` other PDFs. */
export function faultyPdfs(fault: PdfFault, names: readonly string[], used: number): Problem {
  const { message, advice } = pdfProblem(fault, names);
  if (used === 0) return { message, advice };
  // It may never have been meant for a payslip.
  const notPdf =
    names.length === 1
      ? 'If it should hold payslips, export it again as a PDF and add that.'
      : 'If they should hold payslips, export them again as PDFs and add those.';
  const others = used === 1 ? 'the one PDF that can be used' : `the ${formatCount(used)} PDFs that can be used`;
  return { message, advice: `${fault === 'not-pdf' ? notPdf : advice} The job goes on with ${others}.` };
}

/** What a PDF repeats: "a (1).pdf is a copy of a.pdf". */
export const copySentence = ({ name, of }: PdfJob['copies'][number]): string =>
  name === of ? `${name} was added more than once` : `${name} is a copy of ${of}`;

/** What to say of PDFs that are left out because they repeat others in the job. */
export function copiesProblem(copies: PdfJob['copies']): Problem {
  const names = [...new Set(copies.map(({ name }) => name))];
  if (copies.every(({ name, of }) => name === of)) {
    return names.length === 1
      ? { message: `${names[0]} was added more than once.`, advice: 'Its payslips are used once.' }
      : { message: `${formatCount(names.length)} PDFs were added more than once: ${listed(names)}.`, advice: 'Their payslips are used once.' };
  }
  return copies.length === 1
    ? {
        message: `${copySentence(copies[0])}.`,
        advice: `It holds the same payslips as ${copies[0].of}, so they are used once.`,
      }
    : {
        message: `${formatCount(copies.length)} PDFs are copies of others here: ${listed(copies.map(({ name }) => name))}.`,
        advice: 'Each holds the same payslips as the PDF it is a copy of, so they are used once.',
      };
}

const monthAndYear = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A pay period in words: "October 2026". */
export function periodName({ year, month }: PayPeriod): string {
  return monthAndYear.format(Date.UTC(year, month - 1));
}

/** The files of a pay period are named up to this many: those of one with few are the likeliest to be in the job by mistake. */
const PERIOD_FILES_NAMED = 3;

/** A pay period with its files: "October 2026 (10 files)", "August 2026 (1 file: S. K. Iyer.pdf)". */
export function periodGroup({ period, files }: PdfJob['periods'][number]): string {
  const names = files.length <= PERIOD_FILES_NAMED ? `: ${listed(files.map(({ name }) => name))}` : '';
  return `${periodName(period)} (${counted(files.length, 'file')}${names})`;
}

/** Asks which month the job is for, where its files are for several. */
export function periodsProblem(periods: PdfJob['periods']): Problem {
  return {
    message: `These PDFs are for ${formatCount(periods.length)} pay periods: ${listed(periods.map(periodGroup))}.`,
    advice: 'Split them one pay period at a time: every payslip gets the same period in its name, and each employee gets one payslip.',
  };
}

/** Said on the opening panel of an employee list that is there before the PDFs. */
export const listFirst = (name: string): Problem => ({
  message: `${name} is the employee list, which comes second.`,
  advice: 'It is kept for step 2. Now add the payslips: one PDF that holds them all, or a PDF for each employee.',
});

/** What is under way while `count` PDFs are read. */
export const readingLabel = (count: number): string => (count === 1 ? 'Reading the PDF' : 'Reading the PDFs');

/** What is said aloud once the PDFs have been read, for the facts in their bar: "4 PDFs were read: 7 pages." */
export const readSentence = (title: string, files: number, pages: number): string =>
  `${title} ${files === 1 ? 'was' : 'were'} read: ${counted(pages, 'page')}.`;

/**
 * What the list step says of the list: how many employees it holds, how many of its rows are no employee, and that
 * the table under it goes no further than its first `shown` rows, where it does not.
 */
export function listSentence(count: number, leftOut: number, shown: number): string {
  if (count === 0) return 'No employee was read: the chosen columns are empty in every row.';
  const sentences = [`${counted(count, 'employee')} read from this list.`];
  if (leftOut > 0) {
    sentences.push(`${counted(leftOut, 'row has', 'rows have')} neither a name nor an ID and ${leftOut === 1 ? 'is' : 'are'} left out.`);
  }
  if (count + leftOut > shown) sentences.push(`The first ${formatCount(shown)}${leftOut > 0 ? ' rows' : ''} are shown.`);
  return sentences.join(' ');
}

/** Said once the visitor kept the files of one pay period, of the `count` others. */
export const otherPeriodsGone = (count: number): string =>
  count === 1
    ? '1 file for another pay period was taken out of this job. Add it again when you split that period.'
    : `${formatCount(count)} files for other pay periods were taken out of this job. Add them again when you split those periods.`;

/** What is said where list files were added to a job that had a list already, which stays. */
export interface ListKept {
  message: string;
  /** What to do, where there is no file to offer. */
  advice?: string;
  /** What the button that takes the one file after all says. */
  action?: string;
  /** What it says once pressed, while that file is read. */
  reading?: string;
}

/** `canOpen`: whether the button "Open another list" is on the screen, as it is once the second step is open. */
export function listKept(unused: readonly string[], current: string, canOpen: boolean): ListKept {
  const [only, ...others] = unused;
  if (others.length > 0) {
    return {
      message: `${listed(unused)} were not used: ${current} is still the employee list.`,
      advice: canOpen ? 'To use one of them, open it with “Open another list”.' : 'To use one of them, add it by itself.',
    };
  }
  if (only === current) {
    return {
      message: `The new ${current} was not used: the one added before is still the employee list.`,
      action: `Use the new ${current}`,
      reading: `Reading the new ${current}`,
    };
  }
  return {
    message: `${only} was not used: ${current} is still the employee list.`,
    action: `Use ${only} instead`,
    reading: `Reading ${only}`,
  };
}

/** What takes that note's place where the file that was offered could not be read, and the job's list stays. */
export function listNotRead(offered: string, current: string, failure: Problem): ListKept {
  return {
    message:
      offered === current
        ? `The new ${current} could not be read: the one added before is still the employee list.`
        : `${offered} could not be read: ${current} is still the employee list.`,
    advice: failure.advice,
  };
}

/** For a file of a kind that no list of employees comes in. */
export function notAList(name: string): Problem {
  return {
    message: `${name} cannot be read as a list.`,
    advice: 'Save the list as an Excel workbook (.xlsx) or a CSV file and add that.',
  };
}

const SAVE_AGAIN = 'Save it again from Excel and add the new file.';

/** Why an employee list that came before the PDFs cannot be used, on the panel that asks for those. */
export const listFailureFirst = (failure: Problem): Problem =>
  failure.advice === SAVE_AGAIN
    ? { ...failure, advice: 'Save it again from Excel. Add the payslips first, then the new list in step 2.' }
    : failure;

/** Why an employee list cannot be used, and what to do about it. */
export function listFailure(error: unknown, name: string): Problem {
  switch (errorCode(error)) {
    case 'encrypted':
      return {
        message: `${name} is protected with a password.`,
        advice: 'Save a copy without the password and add that copy.',
      };
    case 'unsupported-format':
      return notAList(name);
    case 'corrupt':
      return {
        message: `${name} is damaged and cannot be read.`,
        advice: SAVE_AGAIN,
      };
    case 'worker-crashed':
      return NOT_STARTED;
    default:
      return unreadable([name]);
  }
}

/** Pages of the job by file, as a sentence names them: "Page 2 of Anil.pdf", "pages 3–5 of payroll.pdf". */
export function pagesByFile(pages: readonly number[], files: readonly JobFile[]): string[] {
  const byFile = new Map<number, number[]>();
  for (const page of pages) {
    const { file } = placeOf(page, files);
    byFile.set(file, [...(byFile.get(file) ?? []), page]);
  }
  return [...byFile.values()].map((own, index) => joined(namePages(own, files, index === 0)));
}

/** "Pages 2, 4" as the screen joins its other lists: "Pages 2 and 4". A file name, which may hold commas, stays. */
const joined = (named: string): string =>
  named.replace(/^([Pp]ages )([\d–]+(?:, [\d–]+)+)/, (_, word: string, numbers: string) => word + listed(numbers.split(', ')));

/** What to say of the pages of the job that have no text. */
export function scannedPages(textless: readonly number[], files: readonly JobFile[]): Problem {
  return {
    message: `${listed(pagesByFile(textless, files))} cannot be read.`,
    advice:
      textless.length === 1
        ? 'It is blank or a picture of text, as a scanned page is. In step 3 you choose who it belongs to, or leave it out.'
        : 'They are blank or pictures of text, as scanned pages are. In step 3 you choose who each belongs to, or leave it out.',
  };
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

/** What a finished split wrote: "It holds 300 payslips, 298 of them locked, and a summary sheet that lists them." */
export function writtenSentence(files: readonly PayslipFile[], lockingAsked: boolean): string {
  const payslips = counted(files.length, 'payslip');
  const locked = files.filter((file) => file.protected).length;
  const state =
    locked === 0
      ? lockingAsked
        ? ', not locked,'
        : ''
      : locked === files.length
        ? `, ${files.length === 1 ? 'locked' : 'all locked'},`
        : `, ${formatCount(locked)} of them locked,`;
  return `It holds ${payslips}${state} and a summary sheet that lists ${files.length === 1 ? 'it' : 'them'}.`;
}

/** Whose payslips were not written, because the list has no password that can lock them. */
export function leftOutSentence(names: readonly string[]): string {
  const one = names.length === 1;
  return `${counted(names.length, 'payslip was', 'payslips were')} left out: the list has no password that can be used for ${listed(names)}, so no file was written for ${one ? 'this employee' : 'them'}.`;
}

/** The name of the download: "payslips_Nov2026.zip". */
export function zipName(period: string): string {
  const stem = period
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  return stem === '' ? 'payslips.zip' : `payslips_${stem}.zip`;
}

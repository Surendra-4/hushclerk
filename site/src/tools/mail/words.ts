import { formatBytes } from '@odt/app-kit';
import type { MailAddress } from '@odt/mail/model';
import { hasEnding } from '../../ui/file-type';
import { counted, formatCount } from '../../ui/format-count';
import type { MailKind, OpenStep } from './engine/open-files';
import type { ExportFormat } from './export-plan';
import { FREE_EXPORT_LIMIT } from './limits';

/** Something that went wrong, as the visitor is told about it. */
export interface Problem {
  /** What happened, in one sentence. */
  message: string;
  /** What to do next, in a sentence or two. */
  advice: string;
}

export function messages(count: number): string {
  return counted(count, 'message', 'messages');
}

/**
 * Why a file did not open, and what to do about it. `code` is the reader's code for the file,
 * 'worker-crashed' when the tool itself stopped, or undefined for a failure without one.
 */
export function openProblem(kind: MailKind, code: string | undefined, name: string): Problem {
  switch (code) {
    case 'not-olm':
      if (hasEnding(name, '.pst', '.ost')) {
        return {
          message: `${name} is an Outlook for Windows data file.`,
          advice: 'This page opens the .olm archives that Outlook for Mac exports. It does not read .pst or .ost files.',
        };
      }
      return {
        message: `${name} is not an Outlook for Mac archive.`,
        advice: 'Choose the .olm file that Outlook for Mac made with File, Export.',
      };
    case 'no-mail':
      return {
        message: `${name} holds no mail.`,
        advice: 'It is an Outlook for Mac archive with only contacts, calendars, tasks or notes in it. Export again from Outlook with Mail ticked.',
      };
    case 'not-mbox':
      if (hasEnding(name, '.zip', '.tgz', '.gz', '.tar')) {
        return {
          message: `${name} is still packed.`,
          advice: 'Unpack it first, then add the .mbox file inside. In a Google Takeout download it is in the Mail folder.',
        };
      }
      return {
        message: `${name} is not an mbox file.`,
        advice: 'Choose a file whose name ends in .mbox, such as the one in the Mail folder of a Google Takeout download.',
      };
    case 'not-msg':
      return {
        message: `${name} is not an Outlook message file.`,
        advice: 'Add the .msg files that Outlook saves, or .eml files.',
      };
    case 'not-eml':
    case 'wrong-type':
      return {
        message: `${name} is not an email message file.`,
        advice: 'Add Outlook .msg files or .eml files, or the folder that holds them.',
      };
    case 'empty':
      return {
        message: `${name} is empty.`,
        advice: 'There is nothing in it to read. If it was downloaded or copied, check that the copy finished.',
      };
    case 'damaged':
      return {
        message: `${name} is cut short or damaged.`,
        advice: 'A file that was not copied or downloaded completely looks like this. Copy it again from where it came from, then open the new copy.',
      };
    case 'unreadable':
      return {
        message: `The browser could not read ${name}.`,
        advice: 'Check that it is still where it was and that you are allowed to open it, then add it again.',
      };
    case 'worker-crashed':
      return {
        message: `The tool stopped before ${name} was open.`,
        advice: 'Reload the page and try again. A very large mailbox can need more memory than the browser has free.',
      };
    default:
      return {
        message: `${name} could not be opened.`,
        advice:
          kind === 'messages'
            ? 'Reload the page and try again. If it still does not open, one of the files may be damaged.'
            : 'Reload the page and try again. If it still does not open, the file may be damaged.',
      };
  }
}

/** Why one file of several was left out, as a phrase to follow its name. */
export function leftOutReason(code: string): string {
  switch (code) {
    case 'not-olm':
      return 'not an Outlook for Mac archive';
    case 'no-mail':
      return 'no mail in it';
    case 'not-mbox':
      return 'not an mbox file';
    case 'not-msg':
      return 'not an Outlook message file';
    case 'not-eml':
    case 'wrong-type':
      return 'not an email message file';
    case 'empty':
      return 'empty';
    case 'damaged':
      return 'cut short or damaged';
    case 'unreadable':
      return 'the browser could not read it';
    default:
      return 'could not be opened';
  }
}

/** What is under way while files are opened, and how far along it is when the reader says. */
export function openingStep(step: OpenStep | null): { label: string; count?: string } {
  if (step === null || step.unit === 'entries') return { label: 'Reading the list of folders' };
  if (step.unit === 'files') return { label: `Checking ${counted(step.total ?? 0, 'file', 'files')}` };
  return {
    label: 'Finding the messages',
    count: step.total === null ? formatBytes(step.done) : `${formatBytes(step.done)} of ${formatBytes(step.total)}`,
  };
}

/** Why a message that is listed cannot be shown. `code` is what the reader rejected with. */
export function messageProblem(code: string | undefined): Problem {
  if (code === 'damaged') {
    return {
      message: 'This message is damaged and cannot be read.',
      advice: 'The rest of the mailbox is not affected. An export leaves this message out and names it in its report.',
    };
  }
  if (code === 'worker-crashed') {
    return {
      message: 'The tool stopped while it was reading this message.',
      advice: 'Reload the page and open the file again.',
    };
  }
  return {
    message: 'This message could not be read.',
    advice: 'Try opening it again. An export leaves a message it cannot read out and names it in its report.',
  };
}

/** A sender or recipient as mail programs write one: the name with the address in angle brackets. */
export function addressText({ name, address }: MailAddress): string {
  if (name === '' || name === address) return address;
  return address === '' ? name : `${name} <${address}>`;
}

/** A sender as a list row shows it: the name, or failing that the address. */
export function senderText(from: MailAddress | null): string {
  return from === null ? '' : from.name || from.address;
}

const dayFormats = new Map<string | undefined, Intl.DateTimeFormat>();
const momentFormats = new Map<string | undefined, Intl.DateTimeFormat>();

/**
 * The pieces of a date as a formatter names them. The sentence is put together here and not by
 * the formatter, whose commas and joining words change from one browser version to the next.
 */
function pieces(format: Intl.DateTimeFormat, date: Date): Record<string, string> {
  return Object.fromEntries(format.formatToParts(date).map(({ type, value }) => [type, value]));
}

/**
 * The day a message was sent, for a list row: "21 Mar 2024". On the visitor's own clock unless a
 * time zone is given.
 */
export function listDate(date: Date | null, timeZone?: string): string {
  if (date === null || Number.isNaN(date.getTime())) return '';
  let format = dayFormats.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone });
    dayFormats.set(timeZone, format);
  }
  const { day, month, year } = pieces(format, date);
  return `${day} ${month} ${year}`;
}

/** When a message was sent, in full and with the clock it is told by: "Thursday 21 March 2024 at 14:05 UTC". */
export function fullDate(date: Date | null, timeZone?: string): string {
  if (date === null || Number.isNaN(date.getTime())) return '';
  let format = momentFormats.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short',
      timeZone,
    });
    momentFormats.set(timeZone, format);
  }
  const { weekday, day, month, year, hour, minute, timeZoneName } = pieces(format, date);
  return `${weekday} ${day} ${month} ${year} at ${hour}:${minute} ${timeZoneName}`;
}

/** The export formats as the panel names them, with what each is good for. */
export const FORMAT_WORDS: Record<ExportFormat, { label: string; hint: string }> = {
  eml: { label: 'EML files', hint: 'One .eml file for each message. Most mail programs open them.' },
  mbox: { label: 'MBOX files', hint: 'One .mbox file for each folder, the usual way to move mail to another mail program.' },
  pdf: {
    label: 'PDF files',
    hint: 'One PDF for each message, as text, for reading, printing and filing. Latin, Greek, Cyrillic and Devanagari text is shown; text in other scripts is kept in EML and MBOX exports.',
  },
  index: {
    label: 'Spreadsheet only',
    hint: 'One Excel sheet that lists the messages: folder, date, sender, recipients, subject and attachment names.',
  },
  attachments: {
    label: 'Attachments only',
    hint: 'Every attachment as a file of its own, in its original format, named after its message.',
  },
};

/** What the export button says it will do: "Export 1,204 messages as PDF". */
export function exportLabel(format: ExportFormat, count: number): string {
  switch (format) {
    case 'eml':
      return `Export ${messages(count)} as EML`;
    case 'mbox':
      return `Export ${messages(count)} as MBOX`;
    case 'pdf':
      return `Export ${messages(count)} as PDF`;
    case 'index':
      return `List ${messages(count)} in a spreadsheet`;
    case 'attachments':
      return `Export the attachments of ${messages(count)}`;
  }
}

/** The numbers beside the unlock prompt: how large the export is and where it stops without a licence. */
export function limitFacts(count: number): string {
  return `This export has ${messages(count)}. Without a licence an export stops at ${FREE_EXPORT_LIMIT}.`;
}

/** How far an export has got: "412 of 1,204 messages". */
export function exportCount(done: number, total: number): string {
  return `${formatCount(done)} of ${messages(total)}`;
}

/** How an export ended: what is in the ZIP, and what is not and where that is explained. */
export function exportSummary(format: ExportFormat, exported: number, failed: number): string {
  const verbs: Record<ExportFormat, [one: string, many: string]> = {
    eml: ['was exported', 'were exported'],
    mbox: ['was exported', 'were exported'],
    pdf: ['was exported', 'were exported'],
    index: ['is listed in the spreadsheet', 'are listed in the spreadsheet'],
    attachments: ['was read for its attachments', 'were read for their attachments'],
  };
  const done = `${messages(exported)} ${verbs[format][exported === 1 ? 0 : 1]}.`;
  if (failed === 0) return done;
  return `${done} ${counted(failed, 'message could not be read and was', 'messages could not be read and were')} left out: the report inside the ZIP names ${failed === 1 ? 'it' : 'each one'} with the reason.`;
}

/** Why an export did not finish. `code` is what the worker rejected with. */
export function exportProblem(code: string | undefined): Problem {
  switch (code) {
    case 'fonts-unavailable':
      return {
        message: 'The fonts for PDFs could not be loaded.',
        advice: 'They come from this site when the page opens. Reload the page while you are online, open the file again and export.',
      };
    case 'worker-crashed':
      return {
        message: 'The tool stopped before the export was finished.',
        advice: 'Reload the page, open the file again and export a folder at a time. A very large export can need more memory than the browser has free.',
      };
    default:
      return {
        message: 'The export could not be finished.',
        advice: 'Try again. If it stops again, export a folder at a time to find the folder that causes it.',
      };
  }
}

/** The name of the ZIP an export is saved as: the mailbox's own name, then what was exported. */
export function exportFileName(sourceName: string, format: ExportFormat): string {
  const labels: Record<ExportFormat, string> = { eml: 'EML', mbox: 'MBOX', pdf: 'PDF', index: 'message list', attachments: 'attachments' };
  const stem = sourceName.replace(/\.[^.]+$/, '') || 'Mail';
  return `${stem} - ${labels[format]}.zip`;
}

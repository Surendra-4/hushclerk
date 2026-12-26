import { errorCode } from '@odt/app-kit';
import { openEmlFiles } from '@odt/mail/eml';
import { openMbox } from '@odt/mail/mbox';
import type { Mailbox, OpenProgress } from '@odt/mail/model';
import { openMsgFiles } from '@odt/mail/msg';
import { openOlm } from '@odt/mail/olm';
import { MailToolError } from '../errors';
import { joinMailboxes, mergeMessageLists } from './joined-mailbox';
import type { MailboxPart } from './joined-mailbox';

/** What a page takes: Outlook for Mac archives, mbox files, or loose message files (.msg and .eml). */
export type MailKind = 'olm' | 'mbox' | 'messages';

/** A file as the page hands it over, with where it sat in what was added ("Reports/2024/note.msg"). */
export interface SourceFile {
  path: string;
  file: Blob;
}

/** A file that was left out, with the reader's code for why. */
export interface SkippedFile {
  path: string;
  code: string;
}

/** How far the opening has got. */
export interface OpenStep {
  /** The file being read; '' while loose message files are checked together. */
  path: string;
  done: number;
  /** Null when the reader cannot say how much there is. */
  total: number | null;
  unit: 'bytes' | 'entries' | 'files';
}

export interface OpenedFiles {
  /** The files that opened, as one mailbox. Null when none did. */
  mailbox: Mailbox | null;
  skipped: SkippedFile[];
}

type MessageFiles = { name: string; blob: Blob }[];

function stopped(): MailToolError {
  return new MailToolError('stopped', 'The files are no longer wanted');
}

/** The name of a file without its folders and its extension, as the name of a folder that stands for it. */
function baseName(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.replace(/\.[^.]+$/, '') || name;
}

/** Opens each file as a mailbox of its own. One that a reader turns down is skipped with the reader's code. */
async function openEach(
  files: readonly SourceFile[],
  open: (file: Blob, onProgress: (progress: OpenProgress) => void) => Promise<Mailbox>,
  unit: OpenStep['unit'],
  onStep: (step: OpenStep) => void,
  wanted: () => boolean,
): Promise<OpenedFiles> {
  const parts: MailboxPart[] = [];
  const skipped: SkippedFile[] = [];
  for (const { path, file } of files) {
    try {
      const mailbox = await open(file, ({ done, total }) => {
        // A reader cannot be told to stop. An error from its progress report ends the reading.
        if (!wanted()) throw stopped();
        onStep({ path, done, total, unit });
      });
      parts.push({ name: baseName(path), mailbox });
    } catch (error) {
      const code = errorCode(error);
      if (code === undefined || code === 'stopped') throw error;
      // An empty archive is no archive, which is true and no help.
      skipped.push({ path, code: file.size === 0 ? 'empty' : code });
    }
    if (!wanted()) throw stopped();
  }
  if (parts.length === 0) return { mailbox: null, skipped };
  return { mailbox: parts.length === 1 ? parts[0].mailbox : joinMailboxes(parts), skipped };
}

/**
 * Opens loose message files of one kind together. The readers turn the whole batch down for one
 * file that is not a message, naming it; that file is skipped and the rest are tried again.
 */
async function openTogether(
  files: readonly SourceFile[],
  open: (files: MessageFiles) => Promise<Mailbox>,
  skipped: SkippedFile[],
  wanted: () => boolean,
): Promise<Mailbox | null> {
  let remaining: MessageFiles = files.map(({ path, file }) => ({ name: path, blob: file }));
  while (remaining.length > 0) {
    if (!wanted()) throw stopped();
    try {
      return await open(remaining);
    } catch (error) {
      const code = errorCode(error);
      const named: unknown = error instanceof Error ? Reflect.get(error, 'fileName') : undefined;
      const others = remaining.filter((file) => file.name !== named);
      // An error that names none of the files is not about one of them.
      if (code === undefined || typeof named !== 'string' || others.length === remaining.length) throw error;
      skipped.push({ path: named, code });
      remaining = others;
    }
  }
  return null;
}

async function openMessages(
  files: readonly SourceFile[],
  onStep: (step: OpenStep) => void,
  wanted: () => boolean,
): Promise<OpenedFiles> {
  onStep({ path: '', done: 0, total: files.length, unit: 'files' });
  const outlook = files.filter(({ path }) => /\.msg$/i.test(path));
  const others = files.filter((file) => !outlook.includes(file));
  const skipped: SkippedFile[] = [];
  const mailboxes: Mailbox[] = [];
  for (const mailbox of [
    await openTogether(outlook, openMsgFiles, skipped, wanted),
    await openTogether(others, openEmlFiles, skipped, wanted),
  ]) {
    if (mailbox !== null) mailboxes.push(mailbox);
  }
  if (mailboxes.length === 0) return { mailbox: null, skipped };
  return { mailbox: mailboxes.length === 1 ? mailboxes[0] : mergeMessageLists(mailboxes), skipped };
}

/**
 * Opens what the visitor added as one mailbox. Several archives or mbox files become one mailbox
 * with a top-level folder for each file; loose message files become one list, .msg files first.
 * A file its reader turns down is skipped, and the others still open.
 *
 * `wanted` is asked as the work goes on; once it answers false the opening rejects with
 * MailToolError 'stopped'.
 */
export function openFiles(
  kind: MailKind,
  files: readonly SourceFile[],
  onStep: (step: OpenStep) => void,
  wanted: () => boolean,
): Promise<OpenedFiles> {
  if (kind === 'olm') return openEach(files, openOlm, 'entries', onStep, wanted);
  if (kind === 'mbox') return openEach(files, openMbox, 'bytes', onStep, wanted);
  return openMessages(files, onStep, wanted);
}

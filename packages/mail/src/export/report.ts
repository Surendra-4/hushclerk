import type { Mailbox } from '../model';

/** Something the export had to leave out, and why. */
export interface Failure {
  /** What was left out: "Message", "Attachment report.pdf" or "Folder". */
  item: string;
  folder: string;
  subject: string;
  /** Date and time of the message as text; '' when unknown. */
  date: string;
  messageId: string;
  reason: string;
}

export interface FolderCount {
  label: string;
  exported: number;
  failed: number;
}

export interface ReportData {
  created: Date;
  source: Mailbox['format'];
  messages: 'eml' | 'mbox' | 'pdf' | 'none';
  attachments: 'none' | 'beside' | 'separate';
  /** How many attachments were written as files of their own. */
  attachmentsSaved: number;
  /** Name of the index file inside the export; null when none was asked for. */
  indexName: string | null;
  timeZone: string;
  folders: readonly FolderCount[];
  failures: readonly Failure[];
}

const SOURCES: Record<Mailbox['format'], string> = {
  olm: 'Outlook for Mac archive (.olm)',
  mbox: 'mbox file',
  msg: 'Outlook message files (.msg)',
  eml: 'mail message files (.eml)',
};

const MESSAGES: Record<ReportData['messages'], string> = {
  eml: 'one .eml file per message',
  mbox: 'one .mbox file per folder',
  pdf: 'one .pdf file per message',
  none: 'not written as files',
};

const ATTACHMENTS: Record<ReportData['attachments'], string> = {
  none: 'not saved as separate files',
  beside: 'saved next to their messages',
  separate: 'saved under "Attachments"',
};

function count(value: number, noun: string): string {
  return `${value.toLocaleString('en-US')} ${noun}${value === 1 ? '' : 's'}`;
}

/** Text from a message or an error as part of one report line: no line breaks, no control characters. */
function oneLine(text: string): string {
  return text.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
}

/** Explains a thrown value in one line. */
export function reasonOf(error: unknown): string {
  return oneLine(error instanceof Error ? error.message : String(error)) || 'Unknown error';
}

/**
 * The plain-text report that goes into every export: what was asked for, how many messages each
 * folder gave, and every message, attachment or folder that could not be exported, with the
 * reason. An export without failures says so, which is what makes it possible to rely on it.
 */
export function reportText(data: ReportData): string {
  const exported = data.folders.reduce((sum, folder) => sum + folder.exported, 0);
  const failedMessages = data.failures.filter((failure) => failure.item === 'Message').length;
  const failedOther = data.failures.length - failedMessages;
  // Without message files the messages are read for their attachments or the index, not exported themselves.
  const [done, complete] =
    data.messages === 'none'
      ? ['Read', 'Every selected message was read.']
      : ['Exported', 'Every selected message is in this export.'];
  const leftOut = `${count(failedMessages, 'message')}, ${count(failedOther, 'other item')}`;
  const lines = [
    'Mail export report',
    `Created: ${data.created.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    `Source: ${SOURCES[data.source]}`,
    `Messages: ${MESSAGES[data.messages]}`,
    `Attachments: ${ATTACHMENTS[data.attachments]}`,
    `Index: ${data.indexName ?? 'none'}`,
    `Dates are shown in: ${data.timeZone}`,
    '',
    `${done}: ${count(exported, 'message')}`,
  ];
  if (data.attachments !== 'none') lines.push(`Attachments saved: ${data.attachmentsSaved.toLocaleString('en-US')}`);
  lines.push(
    data.failures.length === 0
      ? `Not exported: nothing. ${complete}`
      : `Not exported: ${leftOut}. They are listed below.`,
    '',
    'Folders',
  );
  for (const folder of data.folders) {
    const failed = folder.failed === 0 ? '' : ` (${folder.failed.toLocaleString('en-US')} not exported)`;
    lines.push(`  ${oneLine(folder.label)}: ${folder.exported.toLocaleString('en-US')}${failed}`);
  }
  if (data.failures.length > 0) {
    lines.push('', 'Not exported');
    data.failures.forEach((failure, index) => {
      const subject = oneLine(failure.subject);
      const quoted = subject === '' ? '' : `"${subject}"`;
      const known = [oneLine(failure.folder), failure.date, quoted, oneLine(failure.messageId)];
      const about = known.filter((part) => part !== '').join(', ');
      lines.push(`${index + 1}. ${oneLine(failure.item)}: ${about}`, `   Reason: ${failure.reason}`);
    });
  }
  return `${lines.join('\r\n')}\r\n`;
}

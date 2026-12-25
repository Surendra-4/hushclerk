import { FREE_EXPORT_LIMIT } from '../tools/mail/limits';
import { pageLink } from './page-link';
import type { ToolPageCopy } from './types';

/** Copy for /olm-converter/. */
export const olmConverter: ToolPageCopy = {
  meta: {
    title: 'Open an .olm file and convert it to EML, MBOX or PDF',
    description:
      'Open an Outlook for Mac archive in your browser, on Windows or Mac. Read mail, save attachments, export EML, MBOX or PDF. The mailbox is never uploaded.',
  },
  headline: 'Open an .olm mailbox without Outlook for Mac',
  support:
    'Go through the folders as you would an inbox, read any message, save attachments and export the mail as EML, MBOX or PDF, on Windows or on a Mac.',
  steps: [
    {
      title: 'Open the archive',
      text: 'Add the .olm file, even one of several gigabytes: the list of folders is read first, and each message only when you open it.',
    },
    {
      title: 'Read the mail',
      text: 'Go through the folders, open any message and save its attachments.',
    },
    {
      title: 'Export what you need',
      text: 'Take the whole mailbox, some folders or single messages as EML, MBOX or one PDF per message, with a spreadsheet that lists them all.',
    },
  ],
  handles: [
    '.olm archives from Outlook for Mac, including ones of several gigabytes',
    'Every mail folder with its messages and attachments, read in the browser like an inbox',
    'Export of the whole mailbox, chosen folders or chosen messages, as EML, MBOX or one PDF per message',
    'Attachments saved as files of their own, named after their message',
    'A spreadsheet index of every message: folder, date, sender, recipients, subject and attachment names',
    'A report with every export that names anything left out, and why',
  ],
  limits: [
    'Contacts and calendars are not exported: the tool handles mail and its attachments.',
    'It does not create .pst files.',
    'A PDF shows the message as text: the pictures and layout of the original email are not reproduced.',
    'A PDF shows text in Latin, Greek, Cyrillic and Devanagari letters. Text in other scripts, and emoji, comes out as placeholder marks in the PDF, while the EML and MBOX exports keep it.',
  ],
  audience: [
    'You are leaving a job, and your mailbox was exported from Outlook for Mac as an .olm file.',
    'You have moved from a Mac to Windows, where Outlook cannot open .olm files.',
    'You are a lawyer or work in HR, and you have been handed a mailbox to read, list or pass on.',
  ],
  questions: [
    {
      question: 'Is my mailbox uploaded?',
      answer:
        'No. Your browser reads the archive on your own computer, and no message or attachment is sent to a server. To check, load this page, switch off your internet connection and open the archive, which still works.',
    },
    {
      question: 'Can I open an .olm file on Windows?',
      answer:
        'Yes. The tool runs in your browser, so it works on Windows the same way it does on a Mac. Outlook for Windows cannot open .olm files itself.',
    },
    {
      question: 'Does it convert OLM to PST?',
      answer:
        'No. It exports EML, MBOX and PDF, and it does not create .pst files. To move mail into another mail program, use EML or MBOX.',
    },
    {
      question: 'How large an archive can it open?',
      answer:
        'Archives of several gigabytes open on an ordinary office laptop. The tool reads the list of folders first and each message only when it is needed, so the archive is never loaded whole.',
    },
    {
      question: 'Are attachments included?',
      answer:
        'Yes. You can save the attachments of any message while you read it, and an export can save every attachment as a file of its own, named after its message.',
    },
    {
      question: 'Which should I choose: EML, MBOX or PDF?',
      answer:
        'EML is one file per message, which most mail programs can open. MBOX keeps a whole folder in one file and is the usual way to move a mailbox between mail programs. PDF is for reading, printing and filing, and shows each message as text.',
    },
    {
      question: 'Does it export contacts and calendars?',
      answer:
        'No. It exports mail and attachments. Contacts and calendar entries in the archive are left out.',
    },
    {
      question: 'Does opening the archive change it?',
      answer: 'No. The file is only read, and nothing is written back to it.',
    },
  ],
  free: {
    summary: `Read mail, save attachments, and export up to ${FREE_EXPORT_LIMIT} messages`,
    text: 'Open the archive, go through every folder, read any message and save its attachments.',
  },
  paid: {
    summary: 'Export in bulk: EML, MBOX or PDF',
    text: 'A paid plan exports the mailbox in bulk: EML, MBOX or a PDF per message, with the attachments and the spreadsheet index.',
  },
  labels: {
    privacy: 'Your mailbox stays on this computer. Nothing is uploaded.',
    emptyState: 'An Outlook for Mac archive: an .olm file',
    unlockPrompt: 'Reading is free. Exporting in bulk needs a paid plan.',
  },
  related: {
    heading: 'Other mail files',
    items: [
      pageLink('/mbox-viewer/', 'Open a Google Takeout .mbox file'),
      pageLink('/msg-to-pdf/', 'Convert Outlook .msg files to PDF'),
    ],
  },
};

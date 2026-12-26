import { FREE_EXPORT_LIMIT } from '../tools/mail/limits';
import { mailFormats } from './mail-formats';
import { pageLink } from './page-link';
import type { ToolPageCopy } from './types';

/** Copy for /olm-converter/. */
export const olmConverter: ToolPageCopy = {
  meta: {
    title: 'OLM viewer and converter: .olm to EML, MBOX or PDF',
    description:
      'Open an Outlook for Mac .olm file on Windows or a Mac, in your browser. Read the mail, save attachments, export EML, MBOX or PDF. Nothing is uploaded.',
  },
  headline: 'Open an .olm file without Outlook for Mac',
  support:
    'Mailbox Converter opens an Outlook for Mac .olm file in your browser, on Windows or a Mac, to read the mail, save attachments and export messages as EML, MBOX or PDF.',
  stepsHeading: 'How to open an .olm file on Windows or a Mac',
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
      text: `Take the messages you tick, the folder you have open or the whole mailbox as EML, MBOX or one PDF per message, with a spreadsheet that lists them: more than ${FREE_EXPORT_LIMIT} messages at a time need a paid plan.`,
    },
  ],
  handles: [
    '.olm archives from Outlook for Mac, including ones of several gigabytes',
    'Every mail folder with its messages and attachments, read in the browser like an inbox',
    `Export as EML, MBOX or one PDF per message: up to ${FREE_EXPORT_LIMIT} messages at a time free, and any number with a paid plan`,
    'A filter that finds messages in a folder by sender or subject',
    'Attachments saved as files of their own, named after their message',
    'A spreadsheet index of the messages you export: folder, date, sender, recipients, subject and attachment names',
    'A report with every export that names anything left out, and why',
  ],
  limits: [
    'Contacts and calendars are not exported: the tool handles mail and its attachments.',
    'It does not create .pst files.',
    'You cannot edit the mail: the archive is only read, and never changed.',
    'A PDF shows the message as text: the pictures and layout of the original email are not reproduced.',
    'A PDF shows text in Latin, Greek, Cyrillic and Devanagari letters. Text in other scripts, and emoji, comes out as placeholder marks in the PDF, while the EML and MBOX exports keep it.',
  ],
  table: mailFormats,
  audience: [
    'You are leaving a job, and your mailbox was exported from Outlook for Mac as an .olm file.',
    'You have moved from a Mac to Windows, where Outlook cannot open .olm files.',
    'You are a lawyer or work in HR, and you have been handed a mailbox to read, list or pass on.',
  ],
  questions: [
    {
      question: 'Can I open an .olm file on Windows?',
      answer:
        'Yes. The tool runs in your browser, so it works on Windows the same way it does on a Mac. Outlook for Windows cannot open .olm files itself.',
      source: {
        text: 'Can’t import (.olm) files from Outlook for Mac to Outlook for Windows, Microsoft Learn',
        href: 'https://learn.microsoft.com/en-us/troubleshoot/outlook/import-export/cannot-import-olm-files',
      },
    },
    {
      question: 'What is an .olm file?',
      answer:
        'It is the archive that Outlook for Mac writes when a mailbox is exported: one file that holds the mail folders, the messages and their attachments, and sometimes contacts and calendars. It is saved in the folder picked for the export. Outlook for Windows does not open it.',
    },
    {
      question: 'Is it free?',
      answer:
        `Opening the archive, reading the mail and saving attachments from a message are free, and so is an export of up to ${FREE_EXPORT_LIMIT} messages at a time. A larger export needs a paid plan.`,
    },
    {
      question: 'Is my mailbox uploaded?',
      answer:
        'No. Your browser reads the archive on your own computer, and no message or attachment is sent to a server. To check, load this page, switch off your internet connection and open the archive, which still works.',
    },
    {
      question: 'Does it convert OLM to PST?',
      answer:
        'No. It does not create .pst files, the format Outlook for Windows imports. You can read the whole archive here on Windows, and export the mail as EML, MBOX or PDF.',
    },
    {
      question: 'Can I import the mail into Apple Mail?',
      answer:
        `Yes. Export the mail as MBOX, which gives a ZIP with one file for each folder, and needs a paid plan for more than ${FREE_EXPORT_LIMIT} messages. Unpack the ZIP, choose Import Mailboxes in the File menu of Apple Mail, then “Files in mbox format”, and pick those files.`,
    },
    {
      question: 'How large an archive can it open?',
      answer:
        'Archives of several gigabytes open on an ordinary office laptop. The tool reads the list of folders first and each message only when it is needed, so the archive is never loaded whole.',
    },
    {
      question: 'Are attachments included?',
      answer:
        'Yes. You can save the attachments of any message while you read it. With a paid plan, one export can save every attachment in the archive as a file of its own, named after its message.',
    },
    {
      question: 'Which should I choose: EML, MBOX or PDF?',
      answer:
        'EML is one file per message, which most mail programs can open. MBOX keeps a whole folder in one file and is the usual way to move a mailbox between mail programs. PDF is for reading, printing and filing, and shows each message as text.',
    },
  ],
  free: {
    summary: `Read mail, save attachments, and export up to ${FREE_EXPORT_LIMIT} messages`,
    text: `Open the archive, go through every folder, read any message and save its attachments. An export takes up to ${FREE_EXPORT_LIMIT} messages.`,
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
      pageLink('/mbox-to-pdf/', 'Convert .mbox files to PDF'),
      pageLink('/msg-to-pdf/', 'Convert .msg files to PDF'),
    ],
  },
};

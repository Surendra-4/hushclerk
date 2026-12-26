import { FREE_EXPORT_LIMIT } from '../tools/mail/limits';
import { mailFormats } from './mail-formats';
import { pageLink } from './page-link';
import type { ToolPageCopy } from './types';

/** Copy for /mbox-viewer/. */
export const mboxViewer: ToolPageCopy = {
  meta: {
    title: 'Online MBOX viewer: open a Google Takeout file, no upload',
    description:
      'Read the .mbox file from Google Takeout in your browser, with no mail program to install. Save attachments, export emails to PDF. Nothing is uploaded.',
  },
  headline: 'Open a Google Takeout .mbox file',
  support:
    'MBOX Viewer opens the .mbox file from Google Takeout in your browser, with nothing to install, to read your Gmail backup by label, save attachments and export mail.',
  stepsHeading: 'How to open an .mbox file from Google Takeout',
  steps: [
    {
      title: 'Find the .mbox file',
      text: 'Unpack your Takeout download and look in its Mail folder for a file usually called All mail Including Spam and Trash.mbox.',
    },
    {
      title: 'Add the file',
      text: 'Your browser reads it on your own computer, and nothing is uploaded.',
    },
    {
      title: 'Read your mail',
      text: 'Your Gmail labels appear as folders, and any message opens with its attachments.',
    },
    {
      title: 'Export what you need',
      text: `Take the messages you tick, the label you have open or the whole mailbox as EML, MBOX or one PDF per message, with the attachments and a spreadsheet that lists the messages: more than ${FREE_EXPORT_LIMIT} at a time need a paid plan.`,
    },
  ],
  handles: [
    '.mbox files from Google Takeout, including very large ones',
    'Gmail labels shown as folders, with each message under every label it has',
    '.mbox files from other mail programs, shown as one folder',
    'Every message and attachment, read in the browser',
    'A filter that finds messages under a label by sender or subject',
    `Export to EML, MBOX or one PDF per message, with attachments and a spreadsheet index: up to ${FREE_EXPORT_LIMIT} messages at a time free, and more with a paid plan`,
  ],
  limits: [
    'The Takeout .zip or .tgz does not open directly: unpack it first and add the .mbox file inside.',
    'Contacts and calendar files from the same Takeout download are not opened.',
    'It cannot put mail back into a Gmail account.',
    'A PDF shows the message as text: the pictures and layout of the original email are not reproduced.',
    'A PDF shows text in Latin, Greek, Cyrillic and Devanagari letters. Text in other scripts, and emoji, comes out as placeholder marks in the PDF, while the EML and MBOX exports keep it.',
  ],
  table: mailFormats,
  audience: [
    'You downloaded your Gmail with Google Takeout and got an .mbox file that nothing on your computer opens.',
    'You have an old mail backup and need to read a few messages or take an attachment out of it.',
    'Someone has handed you an .mbox file to read or pass on.',
  ],
  questions: [
    {
      question: 'What is an .mbox file?',
      answer:
        'It is one file that holds many emails, one after another. Google Takeout delivers your Gmail in this form, and it takes a program that understands the format to read it.',
    },
    {
      question: 'Is it free?',
      answer:
        `Opening the file, reading the mail and saving attachments from a message are free, and so is an export of up to ${FREE_EXPORT_LIMIT} messages at a time. A larger export needs a paid plan.`,
    },
    {
      question: 'Is my mail uploaded?',
      answer:
        'No. Your browser reads the file on your own computer, and no message is sent to a server. To check, load this page, switch off your internet connection and open the file, which still works.',
    },
    {
      question: 'Can I open it without installing a mail program?',
      answer: 'Yes. The file opens in the browser you already have, with nothing to install or set up.',
    },
    {
      question: 'Can I convert an .mbox file to PDF or Excel?',
      answer:
        `Yes. An export makes one PDF for each message, as text, or an Excel sheet that lists every message with its folder, date, sender, recipients, subject and attachment names. Up to ${FREE_EXPORT_LIMIT} messages are free, and a paid plan exports them all.`,
    },
    {
      question: 'Where is the .mbox file in my Takeout download?',
      answer:
        'Unpack the .zip or .tgz file that Google gave you. Inside the Takeout folder there is a Mail folder, and the file in it is usually called All mail Including Spam and Trash.mbox.',
    },
    {
      question: 'Why did Takeout give me several .mbox files?',
      answer:
        'Takeout writes one .mbox file for each label when you choose labels instead of all your mail. Add the files together and they open as one mailbox.',
    },
    {
      question: 'My file is several gigabytes. Will it open?',
      answer:
        'Yes. The tool reads the file once, in slices, to find where each message begins, and after that it reads only the messages you open. That first pass takes a while on a very large file.',
    },
    {
      question: 'Are my Gmail labels kept?',
      answer:
        'Yes. Each label is shown as a folder, with Inbox, Sent and the other Gmail labels first and your own labels after them. A message that has several labels appears under each of them.',
    },
  ],
  free: {
    summary: `Read mail, save attachments, and export up to ${FREE_EXPORT_LIMIT} messages`,
    text: `Open the file, go through your labels, read any message and save its attachments. An export takes up to ${FREE_EXPORT_LIMIT} messages.`,
  },
  paid: {
    summary: 'Bulk export',
    text: 'A paid plan exports your mail in bulk: EML, MBOX or a PDF per message, with the attachments and the spreadsheet index.',
  },
  labels: {
    privacy: 'Your mail stays on this computer. Nothing is uploaded.',
    emptyState: '.mbox files, such as the one from Google Takeout',
    unlockPrompt: 'Reading is free. Exporting in bulk needs a paid plan.',
  },
  related: {
    heading: 'Other mail files',
    items: [
      pageLink('/mbox-to-pdf/', 'Convert .mbox files to PDF'),
      pageLink('/msg-to-pdf/', 'Convert .msg files to PDF'),
      pageLink('/olm-converter/', 'Open an Outlook .olm archive'),
    ],
  },
};

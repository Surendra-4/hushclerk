import { FREE_EXPORT_LIMIT } from '../tools/mail/limits';
import { mailFormats } from './mail-formats';
import { pageLink } from './page-link';
import type { ToolPageCopy } from './types';

/** Copy for /mbox-to-pdf/. */
export const mboxToPdf: ToolPageCopy = {
  meta: {
    title: 'Convert MBOX to PDF: save each email as a PDF, no upload',
    description:
      'Turn the emails in an .mbox file into PDFs named by date and subject, with the attachments beside them. In your browser, with nothing to install.',
  },
  headline: 'Convert an .mbox file to PDF',
  support:
    'MBOX to PDF turns the messages in an .mbox file into PDF files in your browser, one for each message, with the attachments saved beside them.',
  stepsHeading: 'How to save emails from an .mbox file as PDF',
  steps: [
    {
      title: 'Add the .mbox file',
      text: 'Choose one file or several, and your browser reads them on your own computer.',
    },
    {
      title: 'Choose the messages',
      text: 'Tick the ones you need in the list, or take a whole folder or the whole mailbox.',
    },
    {
      title: 'Download the PDFs',
      text: `The format is already set to PDF, so one press gives you a ZIP with a PDF for each message: more than ${FREE_EXPORT_LIMIT} at a time need a paid plan.`,
    },
  ],
  handles: [
    '.mbox files from Google Takeout and from other mail programs, one or several at a time',
    `One PDF for each message: up to ${FREE_EXPORT_LIMIT} at a time free, and more with a paid plan`,
    'At the top of each PDF the subject, From, To, Cc, Bcc, date and attachment names, then the text of the message',
    'File names that begin with the date and time of the message, so that the PDFs sort in order',
    'Attachments saved in their original formats, each beside the PDF of its message',
    'Folders in the ZIP named after your Gmail labels, where a message with several labels is saved once',
    'A spreadsheet that lists the messages, and which PDF each one is in',
    'A report with every export that names anything left out, and why',
  ],
  limits: [
    'The PDFs are not joined into one.',
    'A PDF shows the message as text: the pictures and layout of the original email are not reproduced.',
    'Text in scripts other than Latin, Greek, Cyrillic and Devanagari, and emoji, comes out as placeholder marks in the PDF.',
    'Attachments are not turned into PDF, nor placed inside one.',
    'The pages are A4, and no other size can be chosen.',
    'A Google Takeout download (.zip or .tgz) does not open directly: unpack it first and add the .mbox file inside.',
  ],
  table: mailFormats,
  audience: [
    'You have a mail backup in an .mbox file, and a court, an auditor or a records system asks for PDF.',
    'You need the emails with one client, or about one project, as files that open on any computer.',
    'You are closing a mail account and want to keep its messages in a form that needs no mail program to read.',
  ],
  questions: [
    {
      question: 'Do I get one PDF for each email, or one for all of them?',
      answer:
        'One for each email, together in a ZIP. The tool does not join them into a single PDF. A spreadsheet in the same ZIP lists the messages, and which PDF each one is in.',
    },
    {
      question: 'Is it free?',
      answer:
        `Opening the file and reading the messages are free, and so is converting up to ${FREE_EXPORT_LIMIT} of them at a time. Converting more than that in one go needs a paid plan.`,
    },
    {
      question: 'Is the .mbox file uploaded?',
      answer:
        'No. Your browser reads the file and writes the PDFs on your own computer. To check, load this page, wait a few seconds, switch off your internet connection and convert a message, which still works.',
    },
    {
      question: 'What does a PDF show of the email?',
      answer:
        'The subject, the sender and recipients, the date and the names of the attachments, then the message as text that you can search and copy. Pictures, colours and layout are left out.',
    },
    {
      question: 'What happens to the attachments?',
      answer:
        'Each one is saved beside the PDF of its message, in its original format, with the name of the message in front of its own. If you want the PDFs alone, switch off “Save attachments beside each PDF”.',
    },
    {
      question: 'How are the PDFs named?',
      answer:
        'By the date and time of the message, then its subject, so that they sort in order. Times are in the time zone of your computer, and the PDF says how far that is from UTC. Where two names would be the same, the second gets a number.',
    },
    {
      question: 'Can I convert only some of the messages?',
      answer:
        'Yes. Type part of a sender or a subject into the filter, press “Tick all”, and the export takes what the filter found. You can also tick messages one by one, or take the folder you have open.',
    },
    {
      question: 'Does it work with Hindi, Arabic or Chinese?',
      answer:
        'With Hindi, yes: a PDF shows text in Latin, Greek, Cyrillic and Devanagari letters. Arabic, Chinese and other scripts, and emoji, come out as placeholder marks. For those, choose EML or MBOX as the format, which keeps them.',
    },
  ],
  free: {
    summary: `Read mail, and convert up to ${FREE_EXPORT_LIMIT} messages to PDF`,
    text: `Open the file, read any message and save its attachments. An export makes PDFs of up to ${FREE_EXPORT_LIMIT} messages.`,
  },
  paid: {
    summary: 'A whole mailbox to PDF in one export',
    text: 'A paid plan converts a whole mailbox in one export: a PDF for each message, with the attachments and the spreadsheet that lists them.',
  },
  labels: {
    privacy: 'Your mail stays on this computer. Nothing is uploaded.',
    emptyState: '.mbox files, from Google Takeout or another mail program',
    unlockPrompt: 'Reading is free. Converting in bulk needs a paid plan.',
  },
  related: {
    heading: 'Other mail files',
    items: [
      pageLink('/mbox-viewer/', 'Open a Google Takeout .mbox file'),
      pageLink('/msg-to-pdf/', 'Convert .msg files to PDF'),
      pageLink('/olm-converter/', 'Open an Outlook .olm archive'),
    ],
  },
};

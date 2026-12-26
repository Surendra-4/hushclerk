import { FREE_EXPORT_LIMIT } from '../tools/mail/limits';
import { mailFormats } from './mail-formats';
import { pageLink } from './page-link';
import type { ToolPageCopy } from './types';

/** Copy for /msg-to-pdf/. */
export const msgToPdf: ToolPageCopy = {
  meta: {
    title: 'Convert MSG and EML files to PDF in bulk, without Outlook',
    description:
      'Turn a folder of .msg or .eml emails into PDFs in one go, in your browser, on Windows or a Mac. No Outlook needed, and the emails are never uploaded.',
  },
  headline: 'Convert MSG and EML to PDF in bulk',
  support:
    'MSG to PDF opens a folder of .msg or .eml files in your browser, whether or not you have Outlook, so that you can read any of them and get one PDF for each message.',
  stepsHeading: 'How to convert .msg files to PDF without Outlook',
  steps: [
    {
      title: 'Add the email files',
      text: 'Choose the .msg or .eml files, or the folder that holds them, and your browser reads them on your own computer.',
    },
    {
      title: 'Check the messages',
      text: 'Open any email to read it and to save its attachments.',
    },
    {
      title: 'Convert to PDF',
      text: 'Each message becomes its own PDF, and its attachments can be saved as separate files.',
    },
  ],
  handles: [
    '.msg files, the single-email files that Outlook for Windows saves, and .eml files from other mail programs',
    `Many files at once, or a whole folder: up to ${FREE_EXPORT_LIMIT} messages at a time converted free, and more with a paid plan`,
    'One PDF for each message: subject, From, To, Cc, Bcc, date and attachment names, then the text',
    'Attachments, saved as separate files in their original formats',
    'A report with every export that names any file left out, and why',
  ],
  limits: [
    'The PDF shows each message as text: the pictures and layout of the original email are not reproduced.',
    'A PDF shows text in Latin, Greek, Cyrillic and Devanagari letters. Text in other scripts, and emoji, comes out as placeholder marks in the PDF, while the EML and MBOX exports keep it.',
    'Contacts and calendar entries saved as .msg are not converted.',
    'It converts the .msg and .eml files you add and cannot fetch mail from Outlook or a mail server.',
  ],
  table: mailFormats,
  audience: [
    'You have a folder of emails saved from Outlook and need them as PDFs for a case file, an audit or a records system.',
    'Someone has sent you .msg files and you have no Outlook, for example on a Mac.',
    'You are handing correspondence to a client, a court or a colleague, and it has to open on any computer.',
  ],
  questions: [
    {
      question: 'What is an .msg file?',
      answer:
        'It is a single email saved from Outlook for Windows, with its attachments inside. Few programs other than Outlook can open it.',
    },
    {
      question: 'Can I open .msg files on a Mac, without Outlook?',
      answer:
        'Yes. The tool reads .msg files itself, in your browser, on a Mac, on Windows or on a Chromebook. Reading them is free.',
    },
    {
      question: 'Does it convert .eml files too?',
      answer: 'Yes. Add .eml files, or a folder that holds both kinds, and each message becomes its own PDF.',
    },
    {
      question: 'Is it free?',
      answer:
        `Reading the emails and saving their attachments are free, and so is converting up to ${FREE_EXPORT_LIMIT} messages at a time. Converting more than that in one go needs a paid plan.`,
    },
    {
      question: 'Are my emails uploaded?',
      answer:
        'No. Your browser reads the files on your own computer, and no message or attachment is sent to a server. To check, load this page, switch off your internet connection and add the files, which still works.',
    },
    {
      question: 'What does each PDF contain?',
      answer:
        'The subject, then From, To, Cc, Bcc, the date and the names of the attachments, then the message as text. Pictures and styling in the original email are not reproduced.',
    },
    {
      question: 'What happens to the attachments?',
      answer:
        'Their names are listed at the top of the PDF. The files themselves can be saved separately, in their original formats, named after their message.',
    },
    {
      question: 'What if one of the files cannot be read?',
      answer:
        'It stays in the list under its file name, and the export report names it with the reason. The other files are converted as usual.',
    },
  ],
  free: {
    summary: `Read mail, save attachments, and export up to ${FREE_EXPORT_LIMIT} messages`,
    text: `Add your .msg or .eml files and read any of them, attachments included. An export takes up to ${FREE_EXPORT_LIMIT} messages.`,
  },
  paid: {
    summary: 'Bulk conversion to PDF',
    text: 'A paid plan converts a whole folder of emails at once, one PDF per message, and saves the attachments as separate files.',
  },
  labels: {
    privacy: 'Your emails stay on this computer. Nothing is uploaded.',
    emptyState: 'Outlook .msg files or .eml files, or the folder that holds them',
    unlockPrompt: 'Reading is free. Converting in bulk needs a paid plan.',
  },
  related: {
    heading: 'Other mail files',
    items: [
      pageLink('/mbox-to-pdf/', 'Convert .mbox files to PDF'),
      pageLink('/mbox-viewer/', 'Open a Google Takeout .mbox file'),
      pageLink('/olm-converter/', 'Open an Outlook .olm archive'),
    ],
  },
};

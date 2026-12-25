import { FREE_EXPORT_LIMIT } from '../tools/mail/limits';
import { pageLink } from './page-link';
import { planLengths } from './pricing';
import type { ToolPageCopy } from './types';

/** Copy for /msg-to-pdf/. */
export const msgToPdf: ToolPageCopy = {
  meta: {
    title: 'Convert Outlook .msg files to PDF in bulk, without Outlook',
    description:
      'Turn a folder of Outlook .msg emails into PDFs in one go, in your browser, on Windows or Mac. No Outlook needed, and the emails are never uploaded.',
  },
  headline: 'Convert Outlook .msg files to PDF in bulk',
  support:
    'Add a folder of saved emails, read any of them in your browser and get one PDF for each message, whether or not you have Outlook.',
  steps: [
    {
      title: 'Add the .msg files',
      text: 'Choose the files, or the folder that holds them, and your browser reads them on your own computer.',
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
    '.msg files, the single-email files that Outlook for Windows saves',
    'Many files at once, or a whole folder',
    'One PDF for each message: subject, From, To, Cc, Bcc, date and attachment names, then the text',
    'Attachments, saved as separate files in their original formats',
    'A report with every export that names any file left out, and why',
  ],
  limits: [
    'The PDF shows each message as text: the pictures and layout of the original email are not reproduced.',
    'A PDF shows text in Latin, Greek, Cyrillic and Devanagari letters. Text in other scripts, and emoji, comes out as placeholder marks in the PDF, while the EML and MBOX exports keep it.',
    'Contacts and calendar entries saved as .msg are not converted.',
    'It converts the .msg files you add and cannot fetch mail from Outlook or a mail server.',
  ],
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
      question: 'Do I need Outlook?',
      answer: 'No. The tool reads .msg files itself, in your browser, on Windows, a Mac or a Chromebook.',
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
    {
      question: 'Can I read one .msg file without converting it?',
      answer: 'Yes. Add the file and open it. Reading is free.',
    },
    {
      question: 'Which plan do I need?',
      answer:
        `There is one paid plan, and it covers every tool on this site, .olm archives and .mbox files included. You choose only how long it lasts: ${planLengths}.`,
    },
  ],
  free: {
    summary: `Read mail, save attachments, and export up to ${FREE_EXPORT_LIMIT} messages`,
    text: 'Add your .msg files and read any of them, attachments included.',
  },
  paid: {
    summary: 'Bulk conversion to PDF',
    text: 'A paid plan converts a whole folder of emails at once, one PDF per message, and saves the attachments as separate files.',
  },
  labels: {
    privacy: 'Your emails stay on this computer. Nothing is uploaded.',
    emptyState: 'Outlook .msg files, or the folder that holds them',
    unlockPrompt: 'Reading is free. Converting in bulk needs a paid plan.',
  },
  related: {
    heading: 'Other mail files',
    items: [
      pageLink('/olm-converter/', 'Open an Outlook for Mac .olm archive'),
      pageLink('/mbox-viewer/', 'Open a Google Takeout .mbox file'),
    ],
  },
};

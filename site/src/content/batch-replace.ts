import { MAX_RULES } from '../tools/replace/rules';
import { formatCount } from '../ui/format-count';
import { freeFileLimit } from './pricing';
import { privacyLine } from './shared';
import type { ToolPageCopy } from './types';

/** Copy for /batch-replace/. */
export const batchReplace: ToolPageCopy = {
  meta: {
    title: 'Find and replace in multiple Word, Excel & PowerPoint files',
    description:
      `Find and replace text in multiple Word documents, Excel workbooks and PowerPoint decks at once. Preview every match. Free for up to ${freeFileLimit} files, no upload.`,
  },
  headline: 'Find and replace across Word, Excel and PowerPoint',
  support:
    'Batch Replace applies one list of changes to multiple Word, PowerPoint and Excel documents in your browser, and shows you every match before anything is changed.',
  stepsHeading: 'How to find and replace in multiple files',
  steps: [
    {
      title: 'Add your files',
      text: 'Choose Word, PowerPoint and Excel files, or drop in a whole folder with its subfolders.',
    },
    {
      title: 'List the changes',
      text: 'Type each phrase and what should replace it, or paste two columns from Excel, with changes such as FY 2025-26 to FY 2026-27 or Acme Pvt Ltd to Nova Technologies.',
    },
    {
      title: 'Check the preview',
      text: 'Every match is shown inside its sentence, file by file, and you can switch off any match you want to keep as it is.',
    },
    {
      title: 'Download the result',
      text: 'You get a ZIP of the updated files in their original folders, and a report that lists every change.',
    },
  ],
  handles: [
    `A list of up to ${formatCount(MAX_RULES)} changes, typed in or pasted as two columns from Excel`,
    'Word files: .docx, .docm, .dotx and .dotm',
    'PowerPoint files: .pptx, .pptm, .ppsx, .ppsm, .potx and .potm',
    'Excel files: .xlsx, .xlsm, .xltx and .xltm',
    'In Word: body text, tables, headers, footers, footnotes, endnotes, comments and text boxes',
    'In PowerPoint: slides, speaker notes, comments, slide masters and layouts',
    'In Excel: cell text, comments, text boxes and sheet page headers',
    'Charts in all three, SmartArt in Word and PowerPoint, and document properties such as title and company',
    'A phrase stored in several differently formatted pieces, such as a company name that is partly bold',
  ],
  limits: [
    'Old-format files (.doc, .xls, .ppt) and Excel binary workbooks (.xlsb) are left out and named in the report.',
    'Password-protected files cannot be opened until you remove the password.',
    'Text inside pictures, such as a logo or a scanned page, is not read.',
    'Excel formulas, sheet tab names and table column headers are left unchanged, and the report names the sheet, the tab or the header cell where a phrase of yours stands.',
    'Range names in Excel and drop-down lists typed into Data Validation are left unchanged too, while a list taken from cells changes with them.',
    'The cells a pivot table shows are changed like any others, but the data stored behind it keeps the old text until you refresh it in Excel.',
    'A chart in Word or PowerPoint is updated, but the data sheet stored inside the chart keeps the old text, and the report says where.',
    'A file placed inside another, such as a workbook embedded in a Word document, is not opened.',
    'Automatic numbering labels in Word, such as the word Article in Article 1, are not changed.',
  ],
  table: {
    caption: 'What is changed in each kind of file',
    columns: ['Part of the file', 'Word', 'PowerPoint', 'Excel'],
    rows: [
      ['Main text', 'Body text, tables and text boxes', 'Slides, layouts and masters', 'Cell text and text boxes'],
      ['Headers and notes', 'Headers, footers, footnotes and endnotes', 'Speaker notes', 'Page headers and footers'],
      ['Comments', 'Yes', 'Yes', 'Yes, except one that mentions a person'],
      ['Charts', 'Titles and labels', 'Titles and labels', 'Titles and labels'],
      ['SmartArt', 'Yes', 'Yes', 'No'],
      ['Properties', 'Such as title and company', 'Such as title and company', 'Such as title and company'],
      [
        'Left as it is',
        'Automatic numbering labels and data sheets inside charts',
        'Data sheets inside charts',
        'Formulas, tab names, range names, table headers and typed drop-down lists',
      ],
    ],
  },
  audience: [
    'Your company has a new name, address or phone number, and hundreds of documents still show the old one.',
    'You work at a law or accountancy firm and need a new client name, clause or year in every template: FY 2025-26 becomes FY 2026-27.',
    'You work at an agency and are turning one client’s decks into the next client’s.',
    'You are a translator or in an HR team, and one term has to change across many documents.',
  ],
  questions: [
    {
      question: 'Can Word replace text in several documents at once?',
      answer:
        `Not by itself. Find and Replace in Word works on the document you have open, so a folder of 130 documents means doing the same job 130 times, or writing a macro. Here one list of changes goes through all of them in one job, which needs a paid plan when more than ${freeFileLimit} files change.`,
    },
    {
      question: 'Can I use a list of changes from Excel?',
      answer:
        `Yes. Put what to find in one column and what to replace it with in the next, copy both columns and paste them into a Find field. A list can hold up to ${formatCount(MAX_RULES)} changes.`,
    },
    {
      question: 'Is it free?',
      answer:
        `A job that changes up to ${freeFileLimit} files is free, with the full preview and the report. Changing more files than that in one job needs a paid plan.`,
    },
    {
      question: 'Are my files uploaded anywhere?',
      answer:
        'No. Your browser opens and changes the files on your own computer, and no part of them is sent to a server. To check, load this page, switch off your internet connection and run the job, which still works.',
    },
    {
      question: 'Will the formatting change?',
      answer:
        'Fonts, styles, tables and pictures stay as they are, because only the matched words are rewritten. A replacement that is longer than the original takes more room, as it would if you typed it in Word. Where a phrase is partly bold or partly coloured, the replacement takes the look of its first character.',
    },
    {
      question: 'What happens to my original files?',
      answer:
        'The tool does not change them: it reads them and gives you updated copies in a ZIP. Some browsers can also save the copies to a folder you pick, where a file of the same name is replaced, so pick an empty folder if the originals are to stay.',
    },
    {
      question: 'Is the search case-sensitive?',
      answer:
        'Not unless you ask for it. By default acme also finds Acme and ACME, and a match written in capitals is replaced in capitals, so ACME PVT LTD becomes NOVA TECHNOLOGIES. Straight and curly quotes are treated alike, and so are ordinary and non-breaking spaces.',
    },
    {
      question: 'Can it change part of a longer word by mistake?',
      answer:
        'You can limit any phrase to whole words, so that replacing Sun leaves Sunday alone. The preview also shows each match inside its sentence, where a wrong one is plain to see and can be switched off.',
    },
    {
      question: 'Does it change Excel formulas or sheet names?',
      answer:
        'No. Formulas, sheet tab names and table column headers are left as they are, because other cells can depend on them. If one of your phrases appears there, the report tells you where, so you can change it by hand.',
    },
  ],
  free: {
    summary: `Replace in up to ${freeFileLimit} files`,
    text: `Up to ${freeFileLimit} files are free, with the full preview and the report, nothing to install and no account.`,
  },
  paid: {
    summary: 'Replace in a whole folder as one job',
    text: `A paid plan lifts the ${freeFileLimit}-file limit, so a folder of 130 documents goes through as one job.`,
  },
  labels: {
    privacy: privacyLine,
    emptyState: 'Word, PowerPoint and Excel files, or a whole folder',
    unlockPrompt: `Free for up to ${freeFileLimit} files. More than that needs a paid plan.`,
  },
};

/** The block on /batch-replace/ that shows a phrase stored in pieces being found as one. */
export const splitPhrase = {
  heading: 'Finds a phrase that Word stored in pieces',
  text: 'Word often keeps one phrase as several pieces: when part of it is bold, when a spelling mark sits inside it, or when it was typed in two sittings. A tool that reads one piece at a time never sees the whole phrase. Batch Replace reads the pieces as the sentence you see on the page.',
  label: 'Example',
  inFile: 'In the file',
  pieces: [
    { text: 'Acme', note: 'bold', bold: true },
    { text: ' Pvt', note: 'plain', bold: false },
    { text: ' Ltd', note: 'plain', bold: false },
  ],
  typed: 'You type',
  find: 'Acme Pvt Ltd',
  replace: 'Nova Technologies',
  result: 'You get',
  note: 'The replacement takes the look of the first piece, as it does in Word.',
} as const;

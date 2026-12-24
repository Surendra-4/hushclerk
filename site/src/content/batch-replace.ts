import { freeFileLimit, offers } from './pricing';
import { privacyLine } from './shared';
import type { ToolPageCopy } from './types';

/** Copy for /batch-replace/. */
export const batchReplace: ToolPageCopy = {
  meta: {
    title: 'Find and replace in multiple Word, Excel & PowerPoint files',
    description:
      'Change many phrases across hundreds of .docx, .pptx and .xlsx files at once. Preview every match before anything changes. Your files are never uploaded.',
  },
  headline: 'Find and replace in every file at once',
  support:
    'One list of changes is applied across all your Word, PowerPoint and Excel files, and you see every match before anything is changed.',
  steps: [
    {
      title: 'Add your files',
      text: 'Choose Word, PowerPoint and Excel files, or drop in a whole folder with its subfolders.',
    },
    {
      title: 'List the changes',
      text: 'Type each phrase and what should replace it, such as Acme Pvt Ltd to Nova Technologies, or FY 2025-26 to FY 2026-27.',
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
    'Word, PowerPoint and Excel files in the current formats: .docx, .pptx, .xlsx and their macro-enabled and template versions',
    'In Word: body text, tables, headers, footers, footnotes, endnotes, comments and text boxes',
    'In PowerPoint: slides, speaker notes, comments, slide masters and layouts',
    'In Excel: cell text, comments, text boxes and sheet page headers',
    'Charts in all three, SmartArt in Word and PowerPoint, and document properties such as title and company',
    'A phrase stored in several differently formatted pieces, such as a company name that is partly bold',
  ],
  limits: [
    'Old-format files (.doc, .xls, .ppt) and Excel binary workbooks (.xlsb) are skipped and named in the report.',
    'Password-protected files cannot be opened until you remove the password.',
    'Text inside pictures, such as a logo or a scanned page, is not read.',
    'Excel formulas, sheet tab names and table column headers are left unchanged, and the report lists any that contain your phrase.',
    'Named ranges, drop-down lists and pivot tables in Excel are left unchanged too.',
    'A chart in Word or PowerPoint is updated, but the data sheet stored inside the chart keeps the old text, and the report says where.',
    'A file placed inside another, such as a workbook embedded in a Word document, is not opened.',
    'Automatic numbering labels in Word, such as the word Article in Article 1, are not changed.',
  ],
  audience: [
    'Your company has a new name, address or phone number, and hundreds of documents still show the old one.',
    'You work at a law or accountancy firm and need a new client name, clause or year in every template: FY 2025-26 becomes FY 2026-27.',
    'You work at an agency and are turning one client’s decks into the next client’s.',
    'You are a translator or in an HR team, and one term has to change across many documents.',
  ],
  questions: [
    {
      question: 'Are my files uploaded anywhere?',
      answer:
        'No. Your browser opens and changes the files on your own computer, and nothing is sent to a server. To check, load this page, switch off your internet connection and run the job, which still works.',
    },
    {
      question: 'Will the formatting change?',
      answer:
        'Fonts, styles, tables and pictures stay as they are, because only the matched words are rewritten. A replacement that is longer than the original takes more room, as it would if you typed it in Word. Where a phrase is partly bold or partly coloured, the replacement takes the look of its first character.',
    },
    {
      question: 'What happens to my original files?',
      answer:
        'Nothing. The tool reads them and gives you updated copies in a ZIP, so the originals on your disk stay exactly as they were.',
    },
    {
      question: 'How do I know it found every match?',
      answer:
        'Word often stores one phrase in several pieces, for example when half of a name is bold or a spelling mark sits inside it. The tool reads those pieces as one phrase, so the match is found. The preview then lists every match in every file, so you can see for yourself before anything changes.',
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
      question: 'Does it work with old .doc, .xls and .ppt files?',
      answer:
        'No. It works with the current formats: .docx, .pptx and .xlsx. An old-format file is skipped and named in the report, with a note to save it in the current format and add it again.',
    },
    {
      question: 'Does it change Excel formulas or sheet names?',
      answer:
        'No. Formulas, sheet tab names and table column headers are left as they are, because other cells can depend on them. If one of your phrases appears there, the report tells you where, so you can change it by hand.',
    },
  ],
  free: {
    summary: `Up to ${freeFileLimit} files`,
    text: `Up to ${freeFileLimit} files are free, with the full preview and the report, nothing to install and no account.`,
  },
  paid: {
    summary: `More than ${freeFileLimit} files`,
    text: `A licence lifts the ${freeFileLimit}-file limit, so a folder of 130 documents goes through as one job. Pay once and keep it, or take a one-week pass for a single project.`,
    offers: offers.replace,
  },
  labels: {
    privacy: privacyLine,
    emptyState: 'Word, PowerPoint and Excel files, or a whole folder',
    unlockPrompt: `Free for up to ${freeFileLimit} files. More than that needs a licence.`,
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

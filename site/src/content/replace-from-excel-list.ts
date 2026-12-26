import { MAX_RULES } from '../tools/replace/rules';
import { formatCount } from '../ui/format-count';
import { freeFileLimit } from './pricing';
import type { GuidePageCopy } from './types';

/** Copy for /replace-from-excel-list/. */
export const replaceFromExcelList: GuidePageCopy = {
  meta: {
    title: 'Find and replace in Word from an Excel list, no macro',
    description:
      `Put what to find and what to replace it with in two Excel columns, and run the list through your Word files at once. Up to ${freeFileLimit} files free, no upload.`,
  },
  headline: 'Find and replace from an Excel list',
  support:
    'Batch Replace runs a list of changes from two Excel columns through all your Word, PowerPoint and Excel files, in your browser.',
  plan: [`A job that changes up to ${freeFileLimit} files is free.`, 'A bigger one needs a paid plan.'],
  stepsHeading: 'How to find and replace from an Excel list',
  steps: [
    {
      title: 'Make the list in Excel',
      text: 'Put what to find in one column and what to replace it with in the column to its right, with one change on each row.',
    },
    {
      title: 'Add your files',
      text: 'Choose Word, PowerPoint and Excel files in Batch Replace, or drop in a whole folder with its subfolders.',
    },
    {
      title: 'Paste the list',
      text: 'Copy both columns in Excel and paste them into a Find field, where each row becomes a change of its own.',
    },
    {
      title: 'Check and download',
      text: 'Look through every match in the preview, switch off any you want to keep as it is, and download the result.',
    },
  ],
  results: {
    heading: 'What you get',
    items: [
      'A ZIP of the changed files in their original folders, which leaves your own files as they were',
      'A report, changes.csv, with a row for each change: the file, the place, what was found and what replaced it',
      'A second report, not-changed.csv, when something was left as it was, with the reason',
      'Your list kept in this browser for the next job, until you clear it',
    ],
  },
  limits: [
    'The tool does not open the workbook that holds your list: you copy the two columns and paste them.',
    `A list holds up to ${formatCount(MAX_RULES)} changes: rows beyond that are left out, and the tool says how many.`,
    'A cell with a line break in it is read as two rows, so keep each phrase on one line.',
    'Old-format files (.doc, .xls, .ppt) are left out and named in the report.',
    'Excel formulas, sheet tab names and text inside pictures are not changed.',
  ],
  questions: [
    {
      question: 'What happens when two phrases in the list overlap?',
      answer:
        'The phrase that begins first in the text is replaced, and of two that begin at the same place the longer one is. With both Acme and Acme Pvt Ltd in the list, Acme Pvt Ltd is replaced as a whole.',
    },
    {
      question: 'Can one row change what another row has written?',
      answer:
        'No. The whole list is applied to the original text in one pass, and what one row writes is not searched again. So a list can swap two names, with each of them in the first column of a row.',
    },
    {
      question: 'Should the list have a heading row?',
      answer:
        'No. Copy only the rows that hold changes, because a heading row would be read as a change too. If one gets in, remove it from the list.',
    },
    {
      question: 'Does it match capitals and whole words?',
      answer:
        'Unless you ask for it, neither matters: acme also finds ACME, and Sun also finds Sunday. Every change in the list has a switch for each, Match case and Whole word, which you can press after pasting.',
    },
    {
      question: 'What if the second column is empty?',
      answer: 'The phrase is taken out and nothing is put in its place. The spaces on either side of it stay.',
    },
    {
      question: 'Are my files uploaded?',
      answer: 'No. Your browser reads the list and the files on your own computer, and no part of them is sent to a server.',
    },
  ],
};

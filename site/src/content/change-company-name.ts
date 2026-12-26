import { freeFileLimit } from './pricing';
import type { GuidePageCopy } from './types';

/** Copy for /change-company-name/. */
export const changeCompanyName: GuidePageCopy = {
  meta: {
    title: 'Change a company name in all your Word and Excel files',
    description:
      `Put the new name, address and phone number into all your Word, Excel and PowerPoint files at once, and see what is left to do by hand. Up to ${freeFileLimit} files free.`,
  },
  headline: 'Change the company name in all your documents',
  support:
    'Batch Replace changes an old company name, address and phone number to the new ones in all your Word, Excel and PowerPoint files at once, in your browser.',
  plan: [`A job that changes up to ${freeFileLimit} files is free.`, 'A bigger one needs a paid plan.'],
  stepsHeading: 'How to change a company name in many files',
  steps: [
    {
      title: 'Add your files',
      text: 'Open Batch Replace and drop in the folder that holds your Word, Excel and PowerPoint files, with its subfolders.',
    },
    {
      title: 'List the old and the new',
      text: 'Add a change for each way the old name is written, such as Acme Pvt Ltd and Acme, and one each for the address, the phone number and the web address.',
    },
    {
      title: 'Check the preview',
      text: 'Read each match in its sentence, and switch off any that should keep the old name, such as a line about the history of the company.',
    },
    {
      title: 'Download the files',
      text: 'You get a ZIP of the changed files with a report of every change, and a second report when something was left as it was.',
    },
  ],
  results: {
    heading: 'Where the old name is found and changed',
    items: [
      'In Word: the text, tables, headers, footers, footnotes, endnotes and comments',
      'In PowerPoint: the slides, speaker notes and comments, and the masters and layouts behind the slides',
      'In Excel: the cells, the page headers and footers, and the comments, except one that mentions a person',
      'Text boxes in all three, and in Word also WordArt and a text watermark',
      'The titles and labels of charts, and SmartArt in Word and PowerPoint',
      'Document properties, such as the title, the author and the company',
      'A name stored in several pieces, such as one that is partly bold',
    ],
  },
  limits: [
    'A name inside a picture, such as a logo or a scanned page, is not read: put the new picture in by hand.',
    'The names of files and folders are not changed.',
    'The address that a link opens is not changed, unless you switch on “Include link addresses” in the options.',
    'Excel formulas, sheet tab names, table column headers and typed drop-down lists are not changed, and the report names the sheets where one of them holds the old name.',
    'Range names and SmartArt in Excel are not changed, and the report does not mention them.',
    'A phone number that Excel holds as a number, and not as text, is not found.',
    'The data sheet behind a chart in Word or PowerPoint, and a file placed inside another file, keep the old name.',
    'PDF files, old-format files (.doc, .xls, .ppt) and files with a password are left out and named in the report.',
  ],
  questions: [
    {
      question: 'What if the old name is written in capitals?',
      answer:
        'It is found too, and by default the new name is then written in capitals: a change from Acme Pvt Ltd to Nova Technologies turns ACME PVT LTD into NOVA TECHNOLOGIES. To find only the spelling you typed, press “Match case” on that change.',
    },
    {
      question: 'What if only part of the name is bold?',
      answer:
        'It is still found as one name. The new name takes the look of the first character of the old one, so a name that begins in bold becomes bold as a whole.',
    },
    {
      question: 'What if the name or the address runs over several lines?',
      answer:
        'A phrase is found within one paragraph, however its lines fall, and by default also across a line break typed inside it, which is then taken out. Separate paragraphs are searched one by one. So an address typed as three paragraphs needs three changes, one for each line.',
    },
    {
      question: 'Are email and web addresses changed as well?',
      answer:
        'Yes, where they are written in the text. Give the old domain, such as acme.example, a change of its own: of two phrases that begin at the same place the longer one is replaced, so info@acme.example gets the new domain and not the new name. Where an address is also a link, the address the link opens changes only with “Include link addresses” switched on.',
    },
    {
      question: 'Do my original files change?',
      answer:
        'No. The changed copies come in a ZIP, under the same names and in the same folders. Some browsers can also save them to a folder you pick, where a file of the same name is replaced, so pick an empty one if you want to keep both.',
    },
    {
      question: 'Are the documents uploaded?',
      answer: 'No. Your browser opens and changes them on your own computer, and no part of them is sent to a server.',
    },
  ],
};

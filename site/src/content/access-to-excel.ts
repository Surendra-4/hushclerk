import { FREE_ROWS_PER_TABLE } from '../tools/access/export-plan';
import { formatCount } from '../ui/format-count';
import type { ToolPageCopy } from './types';

/** Copy for /access-to-excel/. */
export const accessToExcel: ToolPageCopy = {
  meta: {
    title: 'Open .accdb and .mdb files without Access, export to Excel',
    description:
      'Open an Access database in your browser on a Mac, a Chromebook or a PC. Browse every table and export to Excel or CSV. The database is never uploaded.',
  },
  headline: 'Open an Access database without Access',
  support:
    'Browse every table in an .accdb or .mdb file and export it to Excel or CSV, on a Mac, a Chromebook or a PC with no Access.',
  steps: [
    {
      title: 'Open the database',
      text: 'Add an .accdb or .mdb file, which your browser reads on your own computer.',
    },
    {
      title: 'See the tables',
      text: 'Every table is listed with its number of rows, so you can tell where the data is.',
    },
    {
      title: 'Look through the rows',
      text: 'Open any table to read it in rows and columns.',
    },
    {
      title: 'Export what you need',
      text: 'Save the tables you choose as one Excel workbook with a sheet per table, or as CSV files.',
    },
  ],
  handles: [
    '.accdb files, the format Access has used since 2007',
    '.mdb files from Access 97 onwards',
    'Every table in the database, with its columns and its number of rows',
    'Export to one Excel workbook with a sheet per table, or to CSV',
    'Numbers, dates and yes/no values exported as such, ready to sort and total',
    'A database with a password, when you know the password',
  ],
  limits: [
    'Forms, reports and saved queries are not shown: you get the tables, which hold the data.',
    'The rows of a linked table are kept in another file or on a server, so they are not shown, and the tool tells you where they are.',
    'Pictures and files stored inside the database are listed by name or size and are not extracted.',
    'You cannot edit the data: the database is only read, and never changed.',
    'Rows are shown and exported in the order the file stores them, which is usually the order they were added in: they are not sorted.',
    'A lookup field shows the value it stores, often a number that points at another table, and the text Access would look up for it is not shown.',
  ],
  audience: [
    'Someone has sent you a database from a school, a clinic, a shop, an NGO or a government office, and you need the data in a spreadsheet.',
    'You work on a Mac or a Chromebook, where Access does not run.',
    'You have an old .mdb file and no copy of Access to open it with.',
    'The database holds patient, student or customer records that you would rather keep on your own computer.',
  ],
  questions: [
    {
      question: 'Do I need Microsoft Access?',
      answer:
        'No. The tool reads the database file itself, so it works on computers that have never had Access, including Macs and Chromebooks.',
    },
    {
      question: 'Is the database uploaded?',
      answer:
        'No. Your browser opens the file on your own computer, and nothing is sent to a server. To check, load this page, switch off your internet connection and open the database, which still works.',
    },
    {
      question: 'Can I see the forms, reports and queries?',
      answer:
        'No. Those are screens and saved searches built on top of the data, and they need Access itself. The data is kept in the tables, and every table is shown.',
    },
    {
      question: 'Can it open a database that has a password?',
      answer:
        'Yes, if you know the password. The tool asks for it and opens the database on your computer. A few kinds of encryption cannot be read, and the tool says so when it meets one.',
    },
    {
      question: 'How big a database can it open?',
      answer:
        'Any size up to the 2 GB that Access itself allows, as long as your computer has the memory to hold the file.',
    },
    {
      question: 'Will numbers and dates arrive in Excel correctly?',
      answer:
        'Numbers, dates and yes/no values are exported as such, so you can sort, filter and total them in Excel. A table with more rows than one sheet can hold, which is 1,048,576, continues on a second sheet.',
    },
    {
      question: 'Should I export to Excel or CSV?',
      answer:
        'Choose Excel if people will read, sort or share the data. Choose CSV if the data is going into another program, or if it holds very long text: an Excel cell stops at 32,767 characters, and CSV keeps the text whole.',
    },
    {
      question: 'Does the tool change my database?',
      answer:
        'No. The file is only read, and nothing is written back to it, so it stays exactly as it was sent to you.',
    },
  ],
  free: {
    summary: `Look through every table, and export up to ${formatCount(FREE_ROWS_PER_TABLE)} rows of each`,
    text: 'Open any database, see every table with its number of rows, and look through the rows.',
  },
  paid: {
    summary: 'Export a big database in full',
    text: 'A paid plan exports a big database in full, to Excel or CSV.',
  },
  labels: {
    privacy: 'Your database stays on this computer. Nothing is uploaded.',
    emptyState: 'An Access database: an .accdb or .mdb file',
    unlockPrompt: 'Viewing is free. Exporting a big database in full needs a paid plan.',
  },
};

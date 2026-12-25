import type { ToolPageCopy } from './types';

/** Copy for /payslip-splitter/. */
export const payslipSplitter: ToolPageCopy = {
  meta: {
    title: 'Split a payslip PDF by employee and password-protect each',
    description:
      'Split one payroll PDF into a payslip or salary slip per employee. Splitting is free, a password on each needs a paid plan, and nothing is uploaded.',
  },
  headline: 'Split a payroll PDF into password-protected payslips',
  support:
    'PayslipSplit turns one payroll PDF and a list of employees into a payslip for each person, named your way and, with a paid plan, locked with that person’s own password.',
  stepsHeading: 'How to split a payroll PDF by employee',
  steps: [
    {
      title: 'Add the payroll PDF',
      text: 'Choose the one PDF that holds every employee’s payslip, as it came from Tally, Excel or your payroll software.',
    },
    {
      title: 'Add the employee list',
      text: 'It is an Excel or CSV file with a name, an employee ID and a password for each person.',
    },
    {
      title: 'Check who gets which pages',
      text: 'The tool finds each employee’s pages by the ID or name printed on them, shows you the result and lets you correct it.',
    },
    {
      title: 'Download the payslips',
      text: 'You get a ZIP with one PDF per employee, named from your pattern and, with a paid plan, protected with that employee’s own password.',
    },
  ],
  handles: [
    'One PDF that holds every employee’s payslip, from Tally, Excel or other payroll software',
    'An employee list in Excel or CSV: name, employee ID and password',
    'Payslips of several pages: a page with no ID or name stays with the payslip before it',
    'File names from a pattern you set, such as {name}_{period}.pdf',
    'With a paid plan, a password on each file: that employee’s own, with AES-256 or AES-128 encryption',
    'A summary sheet in the ZIP that lists every employee, their file and its pages',
  ],
  limits: [
    'A scanned PDF cannot be split automatically: if you cannot select its words with the mouse, it is a picture of the page with no real text to read.',
    'A payroll PDF that is itself protected with a password cannot be read.',
    'A doubtful page is not handed to a neighbour: a page that fits two employees, or someone missing from your list, is left out and shown to you.',
    'It does not email the payslips: you get the files and send them yourself.',
  ],
  audience: [
    'Your payroll runs on Tally or Excel and gives you one PDF for the whole company.',
    'You work at an accountancy firm that prepares salary slips for its clients every month.',
    'You have 300 payslips to send, and each must open only for its own employee.',
    'Until now you have split the PDF and set the passwords by hand, one employee at a time.',
  ],
  questions: [
    {
      question: 'Is salary data uploaded?',
      answer:
        'No. Your browser reads the payroll PDF and the employee list on your own computer, and nothing is sent to a server. To check, load this page, switch off your internet connection and run the split, which still works.',
    },
    {
      question: 'Is it free?',
      answer:
        'Splitting is free: you get one named PDF per employee, in a ZIP. A password on each payslip needs a paid plan.',
    },
    {
      question: 'How does it know which pages belong to whom?',
      answer:
        'It reads the text on every page and looks for an employee ID or a name from your list. Where a page has both, the name is used to confirm the ID. You see who has been given which pages before any file is written.',
    },
    {
      question: 'Could someone be sent another person’s payslip?',
      answer:
        'A page that fits two employees, or looks like the payslip of someone missing from your list, is left out and shown to you. It is not added to a neighbour’s file. You see who gets which pages, and can correct it, before any file is made.',
    },
    {
      question: 'Can each payslip have a different password?',
      answer:
        'Yes, with a paid plan. The password for each employee comes from a column of your list, such as a PAN or a date of birth.',
    },
    {
      question: 'What should the employee list look like?',
      answer:
        'A spreadsheet or CSV file with headings in the first row and one row per employee: a name, an employee ID and a password. Either the ID or the name is enough to find the pages, and both together give a second check. The password can be any column, such as a PAN or a date of birth, and a date is written the way you choose, for example DDMMYYYY.',
      example: {
        caption: 'Example',
        columns: ['Name', 'Employee ID', 'Password'],
        rows: [
          ['Asha Example', 'EMP001', 'Kite4821'],
          ['Ravi Sample', 'EMP002', 'Tent7305'],
        ],
      },
    },
    {
      question: 'Can each file be named after the employee?',
      answer:
        'Yes. You set a pattern such as {name}_{period}.pdf, and the tool fills in the name, the employee ID, the pay period or another column of your list. An example of the result is shown before any file is made.',
    },
    {
      question: 'Will the payslips open on a phone?',
      answer:
        'Some phone PDF apps cannot open files with the strongest protection, AES-256. The tool therefore offers AES-128 as well: choose it if your employees read payslips on their phones, and send yourself one file as a test first.',
    },
    {
      question: 'Does it email the payslips to employees?',
      answer:
        'No. The tool has no server, so it cannot send anything. You get a ZIP of files to send through your own email or HR system.',
    },
  ],
  free: {
    summary: 'Split the PDF, one file per employee',
    text: 'Split the payroll PDF into one named file per employee and download them all as a ZIP, with nothing to install and no account.',
  },
  paid: {
    summary: 'Put a password on every payslip',
    text: 'A paid plan protects each file with that employee’s own password. Where the list has no usable password for someone, the tool stops and asks: you fix the list, or you choose to send those payslips without a password. None goes out unprotected by accident.',
  },
  labels: {
    privacy: 'Your payroll file stays on this computer. Nothing is uploaded.',
    emptyState: 'The payroll PDF first, then the employee list',
    unlockPrompt: 'Splitting is free. A password on each payslip needs a paid plan.',
  },
};

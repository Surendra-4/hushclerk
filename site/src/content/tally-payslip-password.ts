import type { GuidePageCopy } from './types';

/**
 * Copy for /tally-payslip-password/. What it says of TallyPrime was seen on 2026-12-26 in release 7.2.1,
 * in Educational Mode, with an invented payroll of ten employees. What was not tried there is said to be so.
 */
export const tallyPayslipPassword: GuidePageCopy = {
  meta: {
    title: 'Put a password on every payslip from TallyPrime, all at once',
    description:
      'Export the payslips from TallyPrime as PDF, add them with your employee list, and get each one named and locked. No upload. Locking needs a paid plan.',
  },
  headline: 'Put a password on every TallyPrime payslip',
  support:
    'PayslipSplit gives each payslip PDF from TallyPrime its own file name and, with a paid plan, its own password, all in one job and in your browser.',
  plan: ['A password on each payslip needs a paid plan.', 'Splitting and naming the payslips is free.'],
  stepsHeading: 'How to put a password on payslips from TallyPrime',
  steps: [
    {
      title: 'Open the payslips in TallyPrime',
      text: 'Go to Gateway of Tally > Display More Reports > Payroll Reports > Pay Slip and choose All Items, which opens Multi Pay Slip with every employee in it.',
    },
    {
      title: 'Export them as PDF',
      text: 'Press Alt+E and choose Current, press F8 and choose PDF (Read-only document) as the File Format, then choose Export, which writes one PDF for each employee.',
    },
    {
      title: 'Add the PDFs and your list',
      text: 'In PayslipSplit, press “Choose files” and pick all the PDFs, or “Choose a folder” for the folder they are in, then add an Excel or CSV list with the name, employee number and password of each person.',
    },
    {
      title: 'Check, lock and download',
      text: 'Press “Find payslips” and check who gets which file, switch on “Lock each payslip with the employee’s own password”, which needs a paid plan, and press “Split and download”.',
    },
  ],
  results: {
    heading: 'What you get',
    items: [
      'A ZIP, such as payslips_Oct2026.zip, with one PDF for each employee',
      'A new name for each file, from a pattern you set: {name}_{period}.pdf gives Ramesh_Kumar_Oct2026.pdf',
      'With a paid plan, a lock on each payslip that opens only with that employee’s own password, such as a PAN',
      'A summary sheet that lists every employee, their file, the PDF it was taken from and whether it is locked',
      'The PDFs from TallyPrime left as they were',
    ],
  },
  limits: [
    'The names that TallyPrime gives the files are not kept: the new ones come from your list and your pattern.',
    'It splits one pay period at a time: the payslips of two months are two jobs.',
    'It cannot be sure of every payslip: one it doubts is left out until you decide, but a payslip can still be matched to the wrong employee, most easily when someone who is paid is missing from your list.',
    'It does not email the payslips: you get the files and send them yourself.',
    'The steps were tried in TallyPrime 7.2.1 in its Educational Mode, and not in another release, in Tally.ERP 9 or in a licensed copy.',
    'Three things were not tried: printing all the payslips to one PDF, emailing them from TallyPrime, and payslips in a language other than English.',
  ],
  questions: [
    {
      question: 'What should the employee list look like?',
      answer:
        'You make it in a spreadsheet, as an Excel or CSV file with headings in the first row and a row for each employee. Write each name and employee number as TallyPrime prints them, and put the password in any other column, such as a PAN or a date of birth. List everyone who has a payslip, because one can go to the wrong person most easily when someone is missing from the list.',
      example: {
        caption: 'Example',
        columns: ['Name', 'Employee number', 'Password'],
        rows: [
          ['Ramesh Kumar', 'EMP001', 'Kite4821'],
          ['Priya Nair-Menon', 'EMP006', 'Tent7305'],
        ],
      },
    },
    {
      question: 'Which settings matter when I export from TallyPrime?',
      answer:
        'The File Format was XML after a fresh start, so change it to PDF, the only format in which PayslipSplit reads payslips. Under Configure in the same box, Show Employee details was Yes: leave it so, because it prints the employee number on each payslip. With it at No the payslips were matched by name alone, and the tool had no number to check the name against.',
    },
    {
      question: 'Where does TallyPrime put the PDFs?',
      answer:
        'In the folder that the Export box shows as Folder Path, which was C:\\Program Files\\TallyPrime after a fresh start. Each PDF was named after its employee, such as Ramesh Kumar.pdf, even with another File Name typed under Configure. All of them opened without a password.',
    },
    {
      question: 'What if I export several months?',
      answer:
        'Export one month at a time, with the period set by F2 in Multi Pay Slip. If the PDFs in a job are for two months, the tool asks which to keep. An export for August to October names no single month, so there you type the pay period for the file names yourself.',
    },
    {
      question: 'Is it free?',
      answer:
        'Splitting is free, for one payslip or for many: you get one named PDF per employee, in a ZIP. A password on each payslip needs a paid plan.',
    },
    {
      question: 'Are the payslips uploaded?',
      answer: 'No. Your browser reads the PDFs and the list on your own computer, and no part of them is sent to a server.',
    },
  ],
};

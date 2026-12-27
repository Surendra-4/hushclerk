import type { GuidePageCopy } from './types';

/**
 * Copy for /tally-payslip-password/. What it says of TallyPrime was seen on 2026-12-26 and 27 in release
 * 7.2.1, in its Educational Mode, run on Linux through Wine, with an invented payroll of ten employees.
 * Steps 1 and 2 were followed there key by key. The question about what the steps were tried with says
 * what was not.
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
  plan: ['Locking needs a paid plan.', 'Splitting and naming are free.'],
  stepsHeading: 'How to put a password on payslips from TallyPrime',
  steps: [
    {
      title: 'Open the payslips in TallyPrime',
      text: 'Go to Gateway of Tally\u00a0> Display More Reports\u00a0> Payroll Reports\u00a0> Pay Slip, choose All Items, and check the period at the top of Multi Pay Slip, which F2 changes.',
    },
    {
      title: 'Export them as PDF',
      text: 'Press Alt+E and choose Current, press F8 and choose PDF (Read-\u2060only document), press Enter to leave Digital Signature at Not Applicable, and choose Export, which writes one PDF for each employee.',
    },
    {
      title: 'Add the PDFs and your list',
      text: 'In PayslipSplit, press “Choose files” and pick all the PDFs, or “Choose a folder” for a folder that holds nothing else, then add an Excel or CSV list with the name, employee number and password of each person.',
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
      'The PDFs from TallyPrime left as they were, still without a password',
    ],
  },
  limits: [
    'The names that TallyPrime gives the files are not kept: the new ones come from your list and your pattern.',
    'It splits one pay period at a time: the payslips of two months are two jobs.',
    'It cannot be sure of every payslip: one it doubts is left out until you decide, but a payslip can still be matched to the wrong employee, most easily when someone who is paid is missing from your list.',
    'It does not email the payslips: you get the files and send them yourself.',
  ],
  questions: [
    {
      question: 'What should the employee list look like?',
      answer:
        'You make it in a spreadsheet, as an Excel or CSV file with headings in the first row and a row for each employee. Write each name and employee number as TallyPrime prints them, and put the password, such as a PAN, in a column of its own. List everyone who has a payslip, because one can go to the wrong person most easily when someone is missing from the list.',
      example: {
        caption: 'Example',
        columns: ['Name', 'Employee ID', 'Password'],
        rows: [
          ['Ramesh Kumar', 'EMP001', 'Kite4821'],
          ['Anil Kumar', 'EMP005', 'Tent7305'],
        ],
      },
    },
    {
      question: 'Which settings matter when I export from TallyPrime?',
      answer:
        'Check the File Format in the Export box: in the copy that was tried it was XML until it was changed, and PayslipSplit reads payslips in PDF only. Under Configure in the same box, Show Employee details was Yes: leave it so, because it prints the employee number on each payslip. With it at No the payslips were matched by name alone, and the tool had no number to check the name against.',
    },
    {
      question: 'Where does TallyPrime put the PDFs?',
      answer:
        'In the folder that the Export box shows as Folder Path, each named after its employee, such as Ramesh Kumar.pdf, whatever File Name is set. Export into a folder that holds nothing else, because a letter or notice that prints someone’s ID or name can be taken for their payslip. To send an export to a folder you have made for it, press F6 in that box, choose Local drive and then Specify Path, type the path, press Enter until the box is back, and do so every time, because the next export went back to the folder from before.',
    },
    {
      question: 'What if I export several months?',
      answer:
        'Export one month at a time, and make each month a job of its own. If the PDFs in a job are for two months, the tool asks which to keep. An export for August to October names no single month, so there you type the pay period for the file names yourself.',
    },
    {
      question: 'What were these steps tried with?',
      answer:
        'The steps were tried in TallyPrime 7.2.1 in its Educational Mode, run on Linux through Wine: not on Windows itself, in another release, in Tally.ERP 9 or in a licensed copy. The payroll was invented: ten employees, one page each, with no statutory pay heads. Three things were not tried: printing all the payslips to one PDF, emailing them from TallyPrime, and payslips in a language other than English.',
    },
    {
      question: 'Are the payslips uploaded?',
      answer: 'No. Your browser reads the PDFs and the list on your own computer, and no part of them is sent to a server.',
    },
  ],
};

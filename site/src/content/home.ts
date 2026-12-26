import { site } from '../config/site';
import { freeFileLimit } from './pricing';
import type { HomeCopy } from './types';

/** Copy for the home page. */
export const home: HomeCopy = {
  meta: {
    title: `Office file tools that upload nothing | ${site.name}`,
    description:
      'Find and replace across Word, Excel and PowerPoint, open Access, .olm, .mbox, .msg and .xer files, split payslip PDFs. In your browser, nothing uploaded.',
  },
  headline: 'Office file tools that run in your browser and upload nothing',
  support:
    'Each one does a single job on files you would rather not send anywhere: contracts, salary data, private email, patient or student records.',
  jobs: {
    replace:
      `Change a company name, an address or a year in Word, PowerPoint and Excel files at once: up to ${freeFileLimit} files free, and hundreds with a paid plan.`,
    access: 'Open an .accdb or .mdb database without Access and export its tables to Excel or CSV.',
    mail: 'Open an Outlook for Mac archive, a Google Takeout .mbox file or saved .msg emails, and export them as EML, MBOX or PDF.',
    xer: 'Open a Primavera P6 .xer file as an activity table and a Gantt chart, without a P6 licence.',
    payslip:
      'Split one payroll PDF or many into a named payslip or salary slip for each employee and, with a paid plan, put a password on each.',
  },
};

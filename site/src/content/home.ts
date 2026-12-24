import { site } from '../config/site';
import type { HomeCopy } from './types';

/** Copy for the home page. */
export const home: HomeCopy = {
  meta: {
    title: `${site.name}: office file tools that upload nothing`,
    description:
      'Find and replace across Word, Excel and PowerPoint files, open Access, .olm and .xer files, split payslip PDFs. All in your browser, with nothing uploaded.',
  },
  headline: 'Office file tools that run in your browser and upload nothing',
  support:
    'Each one does a single job on files you would rather not send anywhere: contracts, salary data, private email, patient or student records.',
  jobs: {
    replace:
      'Change a company name, an address or a year across hundreds of Word, PowerPoint and Excel files at once.',
    access: 'Open an Access database without Access and export its tables to Excel or CSV.',
    mail: 'Open an Outlook for Mac archive, read the mail and export it as EML, MBOX or PDF.',
    xer: 'Read a Primavera P6 schedule as an activity table and a Gantt chart, without a P6 licence.',
    payslip: 'Split one payroll PDF into a named, password-protected payslip for each employee.',
  },
};

import { site } from '../config/site';
import { accessToExcel } from './access-to-excel';
import { batchReplace } from './batch-replace';
import { olmConverter } from './olm-converter';
import { payslipSplitter } from './payslip-splitter';
import { freeFileLimit } from './pricing';
import { headings } from './shared';
import type { PricingCopy } from './types';
import { xerViewer } from './xer-viewer';

/** Copy for /pricing/. The amounts themselves are in pricing.ts. */
export const pricingPage: PricingCopy = {
  meta: {
    title: `${site.name} pricing: what is free and what is paid`,
    description:
      'Every tool opens your own files and shows you the result free. A licence covers the bulk job or the export. It is a key you paste in, with no account.',
  },
  navLabel: 'Pricing',
  headline: 'Looking is free. The full job is paid.',
  support: `Every tool shows you the result on your own files before it asks for money. A licence covers the rest of the job: more than ${freeFileLimit} files, a complete export, a password on every payslip.`,
  tools: {
    replace: batchReplace,
    access: accessToExcel,
    mail: olmConverter,
    xer: xerViewer,
    payslip: payslipSplitter,
  },
  licensing: {
    heading: 'How a licence works',
    items: [
      'A licence is a key: a line of text that you paste into the site.',
      'Your browser checks the key by itself and remembers it, so there is no account and you paste it once.',
      'Each licence is for one tool. The Mailbox Converter licence covers .olm, .mbox and .msg files alike.',
      'A one-time licence has no end date. A one-week pass works for a week, and a one-year licence for a year.',
    ],
  },
  questions: {
    heading: headings.questions,
    items: [
      {
        question: 'Do I need an account?',
        answer:
          'No. The site has no accounts. A licence is a key that you paste into the tool, and your browser remembers it.',
      },
      {
        question: 'Can I see a tool work on my own files before I pay?',
        answer:
          'Yes. Every tool opens your files and shows the result free: the preview of every match, the tables, the mailbox, the schedule, the split payslips.',
      },
      {
        question: 'Is it a subscription?',
        answer:
          'Four of the five tools are a single payment with no end date. PayslipSplit is licensed by the year, and Batch Replace also has a one-week pass for a single project.',
      },
      {
        question: 'Does entering a key send my files anywhere?',
        answer:
          'No. Your browser checks the key by itself, using a public key built into the site, and your files stay where they are.',
      },
    ],
  },
};

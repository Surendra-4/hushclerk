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
      'Every tool opens your files and shows you the result free. One paid plan covers the bulk job and the export in all five, for 7 days, one month or one year.',
  },
  navLabel: 'Pricing',
  headline: 'Looking is free. The full job is paid.',
  support: `Every tool shows you the result on your own files before it asks for money. One paid plan covers the rest of the job in all five: more than ${freeFileLimit} files, a complete export, a password on every payslip.`,
  toolsHeading: 'What is free, and what a plan adds',
  tools: {
    replace: batchReplace,
    access: accessToExcel,
    mail: olmConverter,
    xer: xerViewer,
    payslip: payslipSplitter,
  },
  licensing: {
    heading: 'How a licence key works',
    items: [
      'A plan comes as a licence key: a line of text that you paste into the site.',
      'Your browser checks the key by itself and remembers it, so there is no account and you paste it once.',
      'The one key covers all five tools, whichever page you paste it into.',
      'The key says when your plan ends. After that the tools go back to their free part, and you can buy again.',
    ],
  },
  questions: {
    heading: headings.questions,
    items: [
      {
        question: 'Do I need an account?',
        answer:
          'No. The site has no accounts. A plan comes as a licence key that you paste into the tool, and your browser remembers it.',
      },
      {
        question: 'Can I see a tool work on my own files before I pay?',
        answer:
          'Yes. Every tool opens your files and shows the result free: the preview of every match, the tables, the mailbox, the schedule, the split payslips.',
      },
      {
        question: 'Is it a subscription?',
        answer:
          'No. Each plan is a single payment for 7 days, one month or one year. Nothing renews by itself, so you are charged again only if you buy again.',
      },
      {
        question: 'What happens when a plan ends?',
        answer:
          'The tools go back to their free part. Every file you have downloaded is yours and keeps working, and you can buy a plan again when the next job comes up.',
      },
      {
        question: 'Which currency are the prices in?',
        answer:
          'Rupees if your device is set to Indian time, and US dollars anywhere else. The switch beside the prices changes it, and your browser remembers your choice.',
      },
      {
        question: 'Does entering a key send my files anywhere?',
        answer:
          'No. Your browser checks the key by itself, using a public key built into the site, and your files stay where they are.',
      },
    ],
  },
};

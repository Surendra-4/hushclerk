import type { ProductId } from '@odt/license';
import { site } from '../config/site';
import { accessToExcel } from './access-to-excel';
import { batchReplace } from './batch-replace';
import { olmConverter } from './olm-converter';
import { payslipSplitter } from './payslip-splitter';
import { planLengths } from './pricing';
import { headings } from './shared';
import type { PricingCopy, ToolPricing } from './types';
import { xerViewer } from './xer-viewer';

interface PricingPageCopy extends PricingCopy {
  /** Over the three plans. For screen readers: on screen the plans need no heading. */
  plansHeading: string;
  /** The line under the plans, and the link to the tools that ends it. */
  free: { text: string; link: string };
  /** Over the two parts, where they stand beside each other. */
  columnHeads: { free: string; paid: string };
  /** What stands before each part where the two are stacked, on a phone, and what is read out everywhere. */
  partLabels: { free: string; paid: string };
}

/** Each tool's free and paid part, in the few words its own content file gives them. */
const tools: Record<ProductId, ToolPricing> = {
  replace: batchReplace,
  access: accessToExcel,
  mail: olmConverter,
  xer: xerViewer,
  payslip: payslipSplitter,
};

/** Copy for /pricing/. The plans, their amounts and the words on their cards are in pricing.ts. */
export const pricingPage: PricingPageCopy = {
  meta: {
    title: `${site.name} pricing: what is free and what is paid`,
    description:
      `Every tool opens your files and shows you the result free. One paid plan covers the bulk job and the export in all five, for ${planLengths}.`,
  },
  navLabel: 'Pricing',
  headline: 'Looking is free. The full job is paid.',
  support: `One plan covers all five tools, for ${planLengths}.`,
  plansHeading: 'Plans',
  free: {
    text: 'Every tool opens your files and shows you the result free, with no account.',
    link: 'Pick a tool',
  },
  toolsHeading: 'What is free, and what a plan adds',
  tools,
  columnHeads: { free: 'Free', paid: 'With a paid plan' },
  partLabels: { free: 'Free', paid: 'Paid' },
  licensing: {
    heading: 'How a licence key works',
    items: [
      'A plan comes as a licence key: a line of text that you paste here or into any tool.',
      'Your browser checks the key by itself and remembers it, so there is no account.',
      'When the plan ends, the tools go back to their free part, and you can buy again.',
    ],
  },
  questions: {
    heading: headings.questions,
    items: [
      {
        question: 'Is it a subscription?',
        answer:
          `No. Each plan is a single payment for ${planLengths}. Nothing renews by itself, so you are charged again only if you buy again.`,
      },
      {
        question: 'When does the time start?',
        answer:
          'When your key is made, not when you first paste it in. Buying again while a plan is running does not add to it: the new key takes the old one’s place, and its time runs from when it was made. Once a key is in, the site shows the day and the minute your plan ends.',
      },
      {
        question: 'What happens when a plan ends?',
        answer:
          'The tools go back to their free part. Every file you have downloaded is yours and keeps working, and you can buy a plan again when the next job comes up.',
      },
    ],
  },
};

/**
 * The limits the copy was written to. They are checked here because a title one character too
 * long, a fourth sentence in an answer or a stray sales word is easy to add and hard to see.
 */
import { describe, expect, it } from 'vitest';
import { toolPages as toolLinks } from '../config/tools';
import { accessToExcel } from './access-to-excel';
import { batchReplace } from './batch-replace';
import { home } from './home';
import { mboxViewer } from './mbox-viewer';
import { msgToPdf } from './msg-to-pdf';
import { olmConverter } from './olm-converter';
import { payslipSplitter } from './payslip-splitter';
import {
  buyLabel,
  currencies,
  currencyWords,
  formatPrice,
  noRenewal,
  notOnSale,
  offers,
  planLengths,
  provisionalLabel,
  provisionalNote,
  singlePayment,
  startingOffer,
} from './pricing';
import { pricingPage } from './pricing-page';
import { privacy } from './privacy';
import { headings, inNewTab, offlineCheck, planFacts, privacyLine, seePlans, seePrivacy, startFree } from './shared';
import type { PageMeta, ToolPageCopy } from './types';
import { xerViewer } from './xer-viewer';
import { ACCEPT as replaceTakes } from '../tools/replace/files';
import { plansNotOnSale } from '../ui/licence-words';

const toolPages: Record<string, ToolPageCopy> = {
  batchReplace,
  accessToExcel,
  olmConverter,
  mboxViewer,
  msgToPdf,
  xerViewer,
  payslipSplitter,
};

const pages: Record<string, { meta: PageMeta }> = { home, ...toolPages, pricingPage, privacy };

interface Line {
  /** Where the words are, such as "xerViewer.questions[3].answer". */
  path: string;
  text: string;
}

/** Every string under `value`. */
function linesIn(value: unknown, path: string): Line[] {
  if (typeof value === 'string') return [{ path, text: value }];
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    return items.flatMap((item, index) => linesIn(item, `${path}[${index}]`));
  }
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => linesIn(item, `${path}.${key}`));
}

const lines = Object.entries({
  home,
  ...toolPages,
  // Its `tools` repeat the free and paid parts of the tool pages.
  pricingPage: { ...pricingPage, tools: undefined },
  privacy,
  shared: { headings, privacyLine, offlineCheck, seePrivacy, startFree, planFacts, seePlans, inNewTab },
  links: Object.fromEntries(toolLinks.map(({ path, linkText }) => [path, linkText])),
  pricing: {
    offers: offers.map((offer) => ({
      name: offer.name,
      length: offer.length,
      payment: singlePayment(offer),
      buy: buyLabel(offer),
    })),
    currencyWords,
    notOnSale,
    plansNotOnSale,
    provisionalLabel,
    provisionalNote,
    noRenewal,
  },
}).flatMap(([name, value]) => linesIn(value, name));

/** The lines `fault` finds, as "path: text", so that a failure names the words to change. */
const offenders = (fault: (line: Line) => boolean): string[] =>
  lines.filter(fault).map(({ path, text }) => `${path}: ${text}`);

const wordCount = (text: string): number => text.trim().split(/\s+/).length;

/** Counts a sentence wherever a full stop or question mark is followed by a capital letter. */
const sentenceCount = (text: string): number => text.split(/(?<=[.?])\s+(?=[A-Z])/).length;

/** The words the brief rules out, as stems: "unlock" also finds "unlocked". The two with `\b` are whole words. */
const RULED_OUT_STEMS = [
  'seamless',
  'effortless',
  'powerful',
  'robust',
  'unlock',
  'supercharg',
  'revolutionary',
  'game-changing',
  'blazing',
  'cutting-edge',
  'simply',
  'just\\b',
  'solutions?\\b',
  'leverag',
  'stakeholder',
];
const RULED_OUT = new RegExp(`\\b(?:${RULED_OUT_STEMS.join('|')})`, 'i');

describe('search listings', () => {
  it.each(Object.entries(pages))('%s fits a search result', (_name, { meta }) => {
    expect(meta.title.length).toBeLessThanOrEqual(60);
    expect(meta.description.length).toBeLessThanOrEqual(155);
  });
});

describe.each(Object.entries(toolPages))('%s', (_name, page) => {
  it('says what the tool does in eight words at most', () => {
    expect(wordCount(page.headline)).toBeLessThanOrEqual(8);
  });

  it('supports the headline with one sentence of 170 characters at most, which says what the tool of that name does', () => {
    expect(sentenceCount(page.support)).toBe(1);
    expect(page.support.length).toBeLessThanOrEqual(170);
    expect(toolLinks.filter(({ name }) => page.support.startsWith(`${name} `))).toHaveLength(1);
  });

  it('heads its steps with the job they do, in 50 characters at most', () => {
    expect(page.stepsHeading).toMatch(/^How to /);
    expect(page.stepsHeading.length).toBeLessThanOrEqual(50);
  });

  it('explains itself in three or four steps of one sentence each', () => {
    expect(page.steps.length).toBeGreaterThanOrEqual(3);
    expect(page.steps.length).toBeLessThanOrEqual(4);
    expect(page.steps.filter((step) => sentenceCount(step.text) !== 1)).toEqual([]);
  });

  // The limit was eight. The ninth is for "Is it free?", which every page answers, and for nothing else.
  it('says whether it is free, and answers five to eight other questions, in one to three sentences each', () => {
    const others = page.questions.filter(({ question }) => question !== 'Is it free?');
    expect(page.questions.length - others.length).toBe(1);
    expect(others.length).toBeGreaterThanOrEqual(5);
    expect(others.length).toBeLessThanOrEqual(8);
    expect(page.questions.filter(({ answer }) => sentenceCount(answer) > 3)).toEqual([]);
  });
});

describe('links between the tool pages', () => {
  it('say what the page does in six words at most, and in 32 characters, which a button on a phone holds', () => {
    expect(toolLinks.filter(({ linkText }) => wordCount(linkText) > 6 || linkText.length > 32)).toEqual([]);
  });

  it('are worded differently for every page, and so are the headings over the steps', () => {
    expect(new Set(toolLinks.map(({ linkText }) => linkText)).size).toBe(toolLinks.length);
    const stepsHeadings = Object.values(toolPages).map(({ stepsHeading }) => stepsHeading);
    expect(new Set(stepsHeadings).size).toBe(stepsHeadings.length);
  });
});

describe('the page of Batch Replace', () => {
  it('names every kind of file the tool takes', () => {
    const named = batchReplace.handles.join(' ').match(/\.[a-z]{4}\b/g);
    expect(named?.toSorted()).toEqual(replaceTakes.toSorted());
  });
});

describe('voice', () => {
  it('uses none of the sales and corporate words the brief rules out', () => {
    expect(offenders(({ text }) => RULED_OUT.test(text))).toEqual([]);
  });

  it('has no exclamation marks and no dashes used as punctuation', () => {
    expect(offenders(({ text }) => /[!—–]| - /.test(text))).toEqual([]);
  });

  it('writes quotation marks and apostrophes as curly ones', () => {
    expect(offenders(({ text }) => /['"]/.test(text))).toEqual([]);
  });

  it('chooses a or an by how the letters of a file type are said', () => {
    expect(offenders(({ text }) => /\ba \.?(?:accdb|eml|mbox|mdb|msg|olm|xer|xlsx?)\b/i.test(text))).toEqual([]);
  });

  it('asks questions in the questions sections and nowhere else', () => {
    expect(offenders(({ path, text }) => text.includes('?') !== path.endsWith('.question'))).toEqual([]);
  });

  it('spells licence the British way', () => {
    expect(offenders(({ text }) => /\blicenses?\b/i.test(text))).toEqual([]);
  });

  it('sells a plan, and never calls it a subscription outside the question that asks', () => {
    expect(offenders(({ path, text }) => /subscri/i.test(text) && !path.endsWith('.question'))).toEqual([]);
  });

  it('keeps the word licence for the key, and for what P6 needs', () => {
    expect(offenders(({ text }) => /(?<!P6 )\blicences?\b(?! (?:key|server)\b)/i.test(text))).toEqual([]);
  });
});

describe('offers', () => {
  it('are the three lengths of the plan, each longer one dearer, in both currencies', () => {
    expect(offers.map(({ plan }) => plan)).toEqual(['week', 'month', 'year']);
    for (const currency of currencies) {
      const amounts = offers.map(({ prices }) => prices[currency].amount);
      expect(amounts).toEqual(amounts.toSorted((a, b) => a - b));
      expect(startingOffer.prices[currency].amount).toBe(amounts[0]);
    }
  });

  it('are priced in the currency each price is listed under', () => {
    for (const { prices } of offers) {
      expect(currencies.map((currency) => prices[currency].currency)).toEqual(currencies);
    }
  });

  it('say beside the buy button that the payment is single, how long it lasts and that it does not renew', () => {
    expect(offers.map(singlePayment)).toEqual([
      // With no-break spaces, which keep each length on one line.
      'A\u00a0single payment for 7\u00a0days.',
      'A\u00a0single payment for one\u00a0month.',
      'A\u00a0single payment for one\u00a0year.',
    ]);
    expect(noRenewal).toBe('It does not renew.');
  });
});

describe('the lengths of the plan', () => {
  it('read as a sentence would list them', () => {
    expect(planLengths).toBe('7 days, one month or one year');
  });

  it('are listed from the offers and never typed out', () => {
    const lengths = offers.map(({ length }) => length);
    const named = (text: string): number => lengths.filter((length) => text.includes(length)).length;
    // Words that name two of them list them, and have to change with what is on sale.
    expect(offenders(({ text }) => named(text) > 1 && !text.includes(planLengths))).toEqual([]);
  });
});

describe('prices', () => {
  it('are written as their own country writes them', () => {
    expect(formatPrice({ amount: 1250, currency: 'USD', provisional: false })).toBe('$1,250');
    expect(formatPrice({ amount: 125000, currency: 'INR', provisional: false })).toBe('₹1,25,000');
  });

  it('are written in pricing.ts and nowhere in the prose', () => {
    expect(offenders(({ text }) => /[$₹€£]\s?\d|\bRs\.? ?\d/.test(text))).toEqual([]);
  });
});

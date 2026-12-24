/**
 * The limits the copy was written to. They are checked here because a title one character too
 * long, a fourth sentence in an answer or a stray sales word is easy to add and hard to see.
 */
import { describe, expect, it } from 'vitest';
import { accessToExcel } from './access-to-excel';
import { batchReplace } from './batch-replace';
import { home } from './home';
import { mboxViewer } from './mbox-viewer';
import { msgToPdf } from './msg-to-pdf';
import { olmConverter } from './olm-converter';
import { payslipSplitter } from './payslip-splitter';
import { planWords, provisionalLabel, provisionalNote, regionLabels } from './pricing';
import { pricingPage } from './pricing-page';
import { privacy } from './privacy';
import { headings, offlineCheck, privacyLine, startFree } from './shared';
import type { PageMeta, ToolPageCopy } from './types';
import { xerViewer } from './xer-viewer';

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

/** Every string under `value`. Offers are passed over: they hold plan and currency codes, not words. */
function linesIn(value: unknown, path: string): Line[] {
  if (typeof value === 'string') return [{ path, text: value }];
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    return items.flatMap((item, index) => linesIn(item, `${path}[${index}]`));
  }
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value as Record<string, unknown>)
    .filter(([key]) => key !== 'offers')
    .flatMap(([key, item]) => linesIn(item, `${path}.${key}`));
}

const lines = Object.entries({
  home,
  ...toolPages,
  // Its `tools` repeat the free and paid parts of the tool pages.
  pricingPage: { ...pricingPage, tools: undefined },
  privacy,
  shared: { headings, privacyLine, offlineCheck, startFree },
  pricing: { planWords, regionLabels, provisionalLabel, provisionalNote },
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

  it('supports the headline with one sentence', () => {
    expect(sentenceCount(page.support)).toBe(1);
  });

  it('explains itself in three or four steps of one sentence each', () => {
    expect(page.steps.length).toBeGreaterThanOrEqual(3);
    expect(page.steps.length).toBeLessThanOrEqual(4);
    expect(page.steps.filter((step) => sentenceCount(step.text) !== 1)).toEqual([]);
  });

  it('answers six to eight questions in one to three sentences each', () => {
    expect(page.questions.length).toBeGreaterThanOrEqual(6);
    expect(page.questions.length).toBeLessThanOrEqual(8);
    expect(page.questions.filter(({ answer }) => sentenceCount(answer) > 3)).toEqual([]);
  });
});

describe('voice', () => {
  it('uses none of the sales and corporate words the brief rules out', () => {
    expect(offenders(({ text }) => RULED_OUT.test(text))).toEqual([]);
  });

  it('has no exclamation marks and no dashes used as punctuation', () => {
    expect(offenders(({ text }) => /[!—–]| - /.test(text))).toEqual([]);
  });

  it('asks questions in the questions sections and nowhere else', () => {
    expect(offenders(({ path, text }) => text.includes('?') !== path.endsWith('.question'))).toEqual([]);
  });

  it('spells licence the British way', () => {
    expect(offenders(({ text }) => /\blicenses?\b/i.test(text))).toEqual([]);
  });
});

describe('prices', () => {
  it('are written in pricing.ts and nowhere in the prose', () => {
    expect(offenders(({ text }) => /[$₹€£]\s?\d|\bRs\.? ?\d/.test(text))).toEqual([]);
  });
});

/**
 * The limits the copy was written to. They are checked here because a title one character too
 * long, a fourth sentence in an answer or a stray sales word is easy to add and hard to see.
 */
import { readdirSync, readFileSync } from 'node:fs';
import type { ProductId } from '@odt/license';
import { describe, expect, it } from 'vitest';
import { guideAt, guides as guideLinks } from '../config/guides';
import { toolById, toolPages as toolLinks } from '../config/tools';
import { about } from './about';
import { accessToExcel } from './access-to-excel';
import { batchReplace } from './batch-replace';
import { home } from './home';
import { kept } from './kept';
import { mboxToPdf } from './mbox-to-pdf';
import { mboxViewer } from './mbox-viewer';
import { msgToPdf } from './msg-to-pdf';
import { olmConverter } from './olm-converter';
import { guideCopy } from './page-copy';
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
import { privacy, privacyCopy } from './privacy';
import { guideWords, headings, inNewTab, offlineCheck, planFacts, privacyLine, seePlans, seePrivacy, startFree } from './shared';
import { termsCopy } from './terms';
import type { FactTable, GuidePageCopy, PageMeta, ToolPageCopy } from './types';
import { xerViewer } from './xer-viewer';
import { guessColumns } from '../tools/payslip/columns';
import { defaultPattern } from '../tools/payslip/file-names';
import { zipName } from '../tools/payslip/words';
import { ACCEPT as replaceTakes } from '../tools/replace/files';
import { plansNotOnSale } from '../ui/licence-words';

const toolPages: Record<string, ToolPageCopy> = {
  batchReplace,
  accessToExcel,
  olmConverter,
  mboxViewer,
  mboxToPdf,
  msgToPdf,
  xerViewer,
  payslipSplitter,
};

/** Every guide there is, by its route, which says whose guide it is. */
const guidePages: Record<string, GuidePageCopy> = Object.fromEntries(
  guideLinks.map(({ path }) => [path, guideCopy(path)]),
);

const pages: Record<string, { meta: PageMeta }> = {
  home,
  ...toolPages,
  ...guidePages,
  pricingPage,
  privacy,
  about,
  terms: termsCopy(false),
};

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
  ...guidePages,
  // Its `tools` repeat the free and paid parts of the tool pages.
  pricingPage: { ...pricingPage, tools: undefined },
  privacy: privacyCopy(false),
  privacyCounted: privacyCopy(true),
  about,
  terms: termsCopy(false),
  termsOnSale: termsCopy(true),
  // Not the names they are kept under, which nobody reads.
  kept: kept.map(({ name, why }) => ({ name, why })),
  shared: { headings, privacyLine, offlineCheck, seePrivacy, startFree, planFacts, seePlans, inNewTab },
  guideWords: { ...guideWords, open: guideLinks.map(({ tool }) => guideWords.open(toolById(tool).name)) },
  links: Object.fromEntries([...toolLinks, ...guideLinks].map(({ path, linkText }) => [path, linkText])),
  howTo: Object.fromEntries(guideLinks.map(({ path, howTo }) => [path, howTo])),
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

/** Words that say nothing of what a page is about. */
const SMALL_WORDS = new Set('a an and as at by each for from in into it no of on or the to with'.split(' '));

/** The words that a title or a heading names its page by, in the singular. */
const namingWords = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map((word) => word.replace(/s$/, ''))
    .filter((word) => !SMALL_WORDS.has(word));

/** The words that the tool pages are named by, in their titles and their headings. */
const toolPageWords = new Set(
  Object.values(toolPages).flatMap(({ meta, headline }) => namingWords(`${meta.title} ${headline}`)),
);

/** What a guide's job is done on or with, which its tool's page names too. A guide that is not listed shares no word. */
const sharedWords: Readonly<Record<string, readonly string[]>> = {
  '/compare-xer-files/': ['xer', 'file'],
  '/replace-from-excel-list/': ['find', 'replace', 'word', 'excel'],
  '/change-company-name/': ['word', 'excel', 'file'],
  '/tally-payslip-password/': ['payslip', 'password'],
};

/** The words of `text` that belong to the tool pages, so that the guide at `path` should not be named by them. */
const takenWords = (path: string, text: string): string[] =>
  namingWords(text).filter((word) => toolPageWords.has(word) && !(sharedWords[path] ?? []).includes(word));

describe.each(Object.entries(guidePages))('the guide at %s', (path, page) => {
  const { name } = toolById(guideAt(path).tool);

  it('names its job in eight words at most', () => {
    expect(wordCount(page.headline)).toBeLessThanOrEqual(8);
  });

  it('opens with one sentence of 170 characters at most, whose subject is the tool that does the job', () => {
    expect(sentenceCount(page.support)).toBe(1);
    expect(page.support.length).toBeLessThanOrEqual(170);
    expect(page.support.startsWith(`${name} `)).toBe(true);
  });

  it('says in two sentences at most what is free and what needs a paid plan', () => {
    expect(page.plan.length).toBeGreaterThanOrEqual(1);
    expect(page.plan.length).toBeLessThanOrEqual(2);
    expect(page.plan.filter((sentence) => sentenceCount(sentence) !== 1 || !sentence.endsWith('.'))).toEqual([]);
    expect(page.plan.join(' ')).toMatch(/\bfree\b/);
    expect(page.plan.join(' ')).toMatch(/\bneeds a paid plan\b/);
  });

  it('heads its steps with the job they do, in 50 characters at most, and has three or four of one sentence each', () => {
    expect(page.stepsHeading).toMatch(/^How to /);
    expect(page.stepsHeading.length).toBeLessThanOrEqual(50);
    expect(page.steps.length).toBeGreaterThanOrEqual(3);
    expect(page.steps.length).toBeLessThanOrEqual(4);
    expect(page.steps.filter((step) => sentenceCount(step.text) !== 1)).toEqual([]);
  });

  it('answers three to six questions in one to three sentences each', () => {
    expect(page.questions.length).toBeGreaterThanOrEqual(3);
    expect(page.questions.length).toBeLessThanOrEqual(6);
    expect(page.questions.filter(({ answer }) => sentenceCount(answer) > 3)).toEqual([]);
  });

  // The tool page is the one to be found for the tool. A guide that named itself after it would compete with it.
  it.each([
    ['title', page.meta.title],
    ['heading', page.headline],
  ])('names its own job in its %s, and nothing that a tool page is named by', (_part, text) => {
    expect(takenWords(path, text)).toEqual([]);
    expect(namingWords(text).filter((word) => !toolPageWords.has(word))).not.toEqual([]);
  });
});

it('would know a guide that is named after a tool page', () => {
  expect(takenWords('/compare-xer-files/', 'Open an .xer file without P6')).toEqual(['open', 'without', 'p6']);
  expect(takenWords('/compare-xer-files/', 'XER viewer for two schedules')).toEqual(['viewer']);
  expect(takenWords('/replace-from-excel-list/', 'Find and replace in multiple files')).toEqual(['multiple', 'file']);
  expect(takenWords('/not-listed/', 'Compare .xer files')).toEqual(['xer', 'file']);
});

describe('links between the tool pages and the guides', () => {
  it('say what the page does in six words at most, and in 32 characters, which a button on a phone holds', () => {
    const links = [...toolLinks, ...guideLinks].map(({ linkText }) => linkText);
    const texts = [...links, ...guideLinks.map(({ howTo }) => howTo)];
    expect(texts.filter((text) => wordCount(text) > 6 || text.length > 32)).toEqual([]);
  });

  it('lead from a tool to its guide in words that say it is a guide, and not a button of the tool', () => {
    expect(guideLinks.filter(({ howTo }) => !howTo.startsWith('How to '))).toEqual([]);
    expect(new Set(guideLinks.map(({ howTo }) => howTo)).size).toBe(guideLinks.length);
  });

  it('are worded differently for every page, and so are the headings over the steps', () => {
    const links = [...toolLinks, ...guideLinks];
    expect(new Set(links.map(({ linkText }) => linkText)).size).toBe(links.length);
    const stepsHeadings = Object.values({ ...toolPages, ...guidePages }).map(({ stepsHeading }) => stepsHeading);
    expect(new Set(stepsHeadings).size).toBe(stepsHeadings.length);
  });
});

/** The code of a tool's screen and of the parts all screens share, without its comments. */
function screenCode(tool: ProductId): string {
  const folders = [`../tools/${tool}/`, '../ui/'].map((folder) => new URL(folder, import.meta.url));
  const files = folders.flatMap((folder) => readdirSync(folder).map((name) => new URL(name, folder)));
  return files
    .filter(({ pathname }) => /(?<!\.test)\.tsx?$/.test(pathname))
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\/|\/\/ .*/g, '');
}

/** Every text that stands whole in the code, between quotes or between tags, as a label does. */
const wholeTexts = (code: string): Set<string> =>
  new Set([...code.matchAll(/['"`>]([^'"`<>{}]+)(?=['"`<])/g)].map(([, text = '']) => text.trim().replace(/\s+/g, ' ')));

/** What a guide puts in quotation marks: the labels it tells the reader to look for in its tool. */
const labelsIn = (path: string): string[] =>
  linesIn(guidePages[path], path).flatMap(({ text }) => [...text.matchAll(/“([^”]+)”/g)].map(([, label = '']) => label));

/** That a tool shows them, and where, is for a browser to say: e2e/tally-guide.spec.ts does for PayslipSplit. */
describe('the labels that a guide quotes', () => {
  it.each(guideLinks.map(({ path, tool }) => [path, tool] as const))('%s: stand whole in the code of its tool, or of the parts all tools share', (path, tool) => {
    const inCode = wholeTexts(screenCode(tool));
    expect(labelsIn(path).filter((label) => !inCode.has(label))).toEqual([]);
  });

  it('are found by this test, and only where they are a label of their own', () => {
    expect(labelsIn('/tally-payslip-password/')).toContain('Find payslips');
    const code = `<Button label="Find them">\n  Lock\n  each\n</Button> <p>Press “Go on” or read: 'It is Stop now'</p>`;
    expect([...wholeTexts(code)]).toEqual(expect.arrayContaining(['Find them', 'Lock each', 'It is Stop now']));
    expect(['Go on', 'Stop'].filter((label) => wholeTexts(code).has(label))).toEqual([]);
  });
});

describe('the guide for TallyPrime', () => {
  const { results, questions } = guideCopy('/tally-payslip-password/');

  it('gives the names of files as PayslipSplit makes them', () => {
    const said = results.items.join(' ');
    expect(said).toContain(zipName('Oct2026'));
    expect(said).toContain(defaultPattern({ nameColumn: 0, idColumn: 1 }));
  });

  it('shows an employee list whose columns PayslipSplit finds by itself', () => {
    const list = questions.find(({ example }) => example !== undefined)?.example;
    expect(guessColumns(list?.columns ?? [])).toEqual({ name: 0, id: 1, password: 2 });
  });
});

describe('the page of Batch Replace', () => {
  it('names every kind of file the tool takes', () => {
    const named = batchReplace.handles.join(' ').match(/\.[a-z]{4}\b/g);
    expect(named?.toSorted()).toEqual(replaceTakes.toSorted());
  });
});

describe('tables', () => {
  /** Every table: the one a tool page has as a section, and the examples under answers. */
  const tables = Object.entries({ ...toolPages, ...guidePages }).flatMap(([name, page]): [string, FactTable][] => [
    ...('table' in page && page.table !== undefined ? [[`${name}.table`, page.table] as [string, FactTable]] : []),
    ...page.questions.flatMap(({ question, example }): [string, FactTable][] =>
      example === undefined ? [] : [[`${name}: ${question}`, example]],
    ),
  ]);

  it.each(tables)('%s has a head for every column and a word in every cell', (_name, { columns, rows }) => {
    expect(new Set(columns).size).toBe(columns.length);
    expect(new Set(rows.map(([first]) => first)).size).toBe(rows.length);
    for (const row of rows) expect(row).toHaveLength(columns.length);
    expect([...columns, ...rows.flat()].filter((cell) => !/[\p{L}\p{N}]/u.test(cell))).toEqual([]);
  });

  it.each(tables)('%s says each thing in a phrase of twelve words at most', (_name, { caption, columns, rows }) => {
    const cells = [caption, ...columns, ...rows.flat()];
    expect(cells.filter((cell) => wordCount(cell) > 12 || cell.endsWith('.'))).toEqual([]);
  });

  it('show an employee list whose columns PayslipSplit finds by itself', () => {
    const list = payslipSplitter.questions.find(({ example }) => example !== undefined)?.example;
    expect(guessColumns(list?.columns ?? [])).toEqual({ name: 0, id: 1, password: 2 });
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

  // The terms are the exception: what a plan gives is a licence, and there it has to be called one.
  it('keeps the word licence for the key, and for what P6 needs, outside the terms', () => {
    const other = /(?<!P6 )\blicences?\b(?! (?:key|server)\b)/i;
    expect(offenders(({ path, text }) => !path.startsWith('terms') && other.test(text))).toEqual([]);
  });

  // One person runs the site. "US" is a country and not a speaker, and an address is not read as words.
  it('speaks for one person, and never says we, our, ours, ourselves or us', () => {
    const speaksAsMany = (text: string): boolean => /\b(?:we|ours?|ourselves)\b/i.test(text) || /\b[Uu]s\b/.test(text);
    expect(offenders(({ path, text }) => !path.endsWith('.href') && speaksAsMany(text))).toEqual([]);
  });

  // The privacy page speaks of the site and of whoever runs it. A question is the visitor’s own words, what
  // stands in quotation marks is somebody’s, and an address is not read as words.
  it('has the privacy page say neither I, me nor my', () => {
    const spoken = (text: string): string => text.replace(/“[^”]*”/g, '').replace(/\S+[@/]\S+/g, '');
    const onPrivacy = ({ path }: Line): boolean => /^(?:privacy|kept)/.test(path) && !/\.(?:question|href)$/.test(path);
    expect(offenders((line) => onPrivacy(line) && /\b(?:I|[Mm]e|[Mm]y)\b/.test(spoken(line.text)))).toEqual([]);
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

describe('the terms', () => {
  const said = (onSale: boolean): string => JSON.stringify(termsCopy(onSale));

  it('say that plans are not on sale for as long as none can be bought, and no longer', () => {
    expect(said(false)).toContain(plansNotOnSale);
    expect(said(false)).toContain('Before they are, this page will state the refund terms.');
    // A consumer’s own rights are said once there is something to pay for.
    expect(said(true)).toContain('Nothing in these terms affects those rights.');
    expect(said(false)).not.toContain('Nothing in these terms affects those rights.');
    expect(said(true)).not.toMatch(/not on sale/i);
  });

  it('print the refund statement wherever plans are on sale, and nowhere else', () => {
    const statement = ['Money back within 14 days.', 'Ask by email.'];
    for (const paragraph of statement) {
      expect(JSON.stringify(termsCopy(true, statement))).toContain(paragraph);
      expect(JSON.stringify(termsCopy(false, statement))).not.toContain(paragraph);
    }
    // Under a heading of its own, which is not there without something to stand under it.
    const headings = (onSale: boolean, said: readonly string[]): string[] => termsCopy(onSale, said).sections.map(({ heading }) => heading);
    expect(headings(true, statement)).toContain('Refunds');
    expect(headings(false, statement)).not.toContain('Refunds');
    expect(headings(true, [])).not.toContain('Refunds');
  });

  it('give the free part of each tool and what a plan adds as the pricing page does', () => {
    for (const { free, paid } of Object.values(pricingPage.tools)) {
      expect(said(false)).toContain(free.summary);
      expect(said(false)).toContain(paid.summary);
    }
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

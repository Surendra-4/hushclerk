import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type Guide, guides } from '../config/guides';
import { routes } from '../config/routes';
import { type Tool, toolById, toolPageAt, toolPages, tools } from '../config/tools';
import { plansNotOnSale } from '../ui/licence-words';
import { about } from './about';
import { batchReplace, splitPhrase } from './batch-replace';
import { home } from './home';
import { kept } from './kept';
import { pageCopy } from './page-copy';
import {
  buyLabel,
  currencies,
  currencyWords,
  formatPrice,
  noRenewal,
  notOnSale,
  offers,
  planTitles,
  provisionalLabel,
  singlePayment,
  startingOffer,
  startingPriceIsProvisional,
  suitedTo,
  yearPerMonth,
} from './pricing';
import { pricingPage } from './pricing-page';
import { privacy, privacyCopy } from './privacy';
import { guideWords, headings, inNewTab, offlineCheck, planFacts, privacyLine, seePlans, seePrivacy, startFree } from './shared';
import { termsCopy } from './terms';
import { updated } from './updated';

/** What layouts/ToolPage.astro adds to the copy of the tool page at `path`. */
function aroundTool(path: string): unknown {
  const isHere = (tool: Tool): boolean => [tool, ...tool.companions].some((page) => page.path === path);
  const ownGuides = guides.filter(({ tool }) => toolById(tool).path === path).map(({ howTo }) => howTo);
  return {
    // Left out where there are none, as they are on the page.
    guides: ownGuides.length === 0 ? undefined : ownGuides,
    name: toolPageAt(path).name,
    shared: { headings, inNewTab, offlineCheck, planFacts, seePlans, seePrivacy, startFree, plansNotOnSale },
    startingPrice: [
      startingOffer.length,
      ...currencies.map((currency) => [
        formatPrice(startingOffer.prices[currency]),
        startingPriceIsProvisional[currency] ? provisionalLabel : '',
      ]),
    ],
    otherTools: tools
      .filter((tool) => !isHere(tool))
      .flatMap((tool) => [tool, ...tool.companions])
      .map(({ linkText }) => linkText),
  };
}

/** What layouts/GuidePage.astro adds to the copy of a guide. */
const aroundGuide = (guide: Guide): unknown => ({
  open: guideWords.open(toolById(guide.tool).name),
  plansNotOnSale,
  headings: [headings.limits, headings.questions, guideWords.others],
  otherGuides: guides.filter((other) => other !== guide).map(({ linkText }) => linkText),
  otherTools: tools
    .filter(({ id }) => id !== guide.tool)
    .flatMap((tool) => [tool, ...tool.companions])
    .map(({ linkText }) => linkText),
});

/** The words on each page: its own copy, and what its layout takes from elsewhere. A new line in a layout goes here too. */
const wordsOn: Readonly<Record<string, unknown>> = {
  ...Object.fromEntries(toolPages.map(({ path }) => [path, { copy: pageCopy[path], around: aroundTool(path) }])),
  ...Object.fromEntries(guides.map((guide) => [guide.path, { copy: pageCopy[guide.path], around: aroundGuide(guide) }])),
  '/batch-replace/': { copy: { ...batchReplace, splitPhrase }, around: aroundTool('/batch-replace/') },
  '/': {
    copy: home,
    privacyLine,
    seePlans,
    tools: tools.map((tool) => [tool, ...tool.companions].map(({ name, formats }) => [name, formats.map(({ label }) => label)])),
    privacy: [privacy.headline, privacy.support, privacy.offlineTest.items, privacy.explanation.heading],
    pricing: [pricingPage.headline, pricingPage.support],
  },
  '/pricing/': {
    // Its `tools` hold the whole copy of each tool page, of which it shows two lines.
    copy: { ...pricingPage, tools: undefined },
    tools: tools.map((tool) => [
      [tool, ...tool.companions].map(({ name }) => name),
      pricingPage.tools[tool.id].free.summary,
      pricingPage.tools[tool.id].paid.summary,
    ]),
    plans: offers.map((offer) => [
      planTitles[offer.plan],
      currencies.map((currency) => formatPrice(offer.prices[currency])),
      suitedTo[offer.plan],
      singlePayment(offer),
      buyLabel(offer),
    ]),
    shared: { currencyWords, noRenewal, notOnSale, yearPerMonth: currencies.map(yearPerMonth) },
  },
  // What it says with the page views counted, and without.
  '/privacy/': { copy: [privacyCopy(true), privacyCopy(false)], kept: kept.map(({ name, why }) => [name, why]) },
  '/about/': { copy: about },
  // What it says with plans on sale, and without.
  '/terms/': { copy: [termsCopy(true), termsCopy(false)] },
};

/** As JSON, with the keys of every object sorted, since their order in the code changes nothing on the page. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    typeof part === 'object' && part !== null && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  );

const sealOf = (path: string, date: string): string =>
  createHash('sha256').update(canonical([date, wordsOn[path]])).digest('hex').slice(0, 12);

/** An entry of updated.ts for the page as it is now. */
const entry = (path: string, date: string): string => `  { path: '${path}', date: '${date}', seal: '${sealOf(path, date)}' },`;

describe('the day each page was last changed', () => {
  it('is given for every page, once', () => {
    expect(updated.map(({ path }) => path).toSorted()).toEqual(routes.toSorted());
    expect(Object.keys(pageCopy).toSorted()).toEqual(routes.toSorted());
    expect(Object.keys(wordsOn).toSorted()).toEqual(routes.toSorted());
  });

  it('is a day of the calendar', () => {
    const isDay = (date: string): boolean =>
      /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(date).toJSON()?.slice(0, 10) === date;
    expect(updated.filter(({ date }) => !isDay(date))).toEqual([]);
  });

  it('changes with the words on the page, and never without them', () => {
    const today = new Date().toISOString().slice(0, 10);
    const stale = updated.filter(({ path, date, seal }) => seal !== sealOf(path, date));
    expect(
      stale.map(({ path }) => path),
      [
        'These pages no longer match their entries in src/content/updated.ts.',
        'If words on them changed, put these lines in place of the old ones:',
        ...stale.map(({ path }) => entry(path, today)),
        'If no word did, as when code is moved or renamed, put these, which keep the date:',
        ...stale.map(({ path, date }) => entry(path, date)),
        'If only a date in updated.ts did, put the old one back.\n',
      ].join('\n'),
    ).toEqual([]);
  });
});

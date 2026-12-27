/**
 * /llms.txt and /pricing.md: the site in Markdown, for assistants that read files and not pages. Every
 * fact is taken from the copy and the settings that the pages are built from, so neither file can say
 * what the pages do not. While nothing can be bought, or a price is provisional, both say so.
 */
import { checkoutUrl } from '../config/checkout';
import { guides } from '../config/guides';
import { absoluteUrl, site } from '../config/site';
import { toolPages, tools } from '../config/tools';
import { plansNotOnSale } from '../ui/licence-words';
import { plansOnSale } from '../ui/plans-on-sale';
import { about } from './about';
import { home } from './home';
import { guideCopy, pageCopy } from './page-copy';
import { currencies, formatPrice, notOnSale, offers, planTitles, provisionalNote, suitedTo } from './pricing';
import { pricingPage } from './pricing-page';
import { privacy } from './privacy';
import { guideWords, planFacts } from './shared';
import { terms } from './terms';
import type { Currency, Offer, ToolPageCopy } from './types';
import { updatedOn } from './updated';

const bullets = (items: readonly string[]): string => items.map((item) => `- ${item}`).join('\n');

function toolCopy(path: string): ToolPageCopy {
  const copy = pageCopy[path];
  if (copy === undefined || !('limits' in copy)) throw new Error(`No tool page has its copy at ${path}`);
  return copy as ToolPageCopy;
}

/** What has to be known before any price: that nothing can be bought yet, and that the amounts may change. */
function saleStatus(): string {
  const onSale = plansOnSale(offers, checkoutUrl);
  const provisional = offers.some(({ prices }) => currencies.some((currency) => prices[currency].provisional));
  return [
    ...(currencies.some((currency) => onSale[currency]) ? [] : [plansNotOnSale]),
    ...(provisional ? [provisionalNote] : []),
  ].join(' ');
}

/** "$7 (provisional, not on sale yet)", and "$7" alone once the price is confirmed and the plan is on sale. */
function priceCell({ plan, prices }: Offer, currency: Currency): string {
  const notes = [
    ...(prices[currency].provisional ? ['provisional'] : []),
    ...(checkoutUrl(plan, currency) === undefined ? [notOnSale.toLowerCase()] : []),
  ];
  return formatPrice(prices[currency]) + (notes.length === 0 ? '' : ` (${notes.join(', ')})`);
}

/** The site at a glance, in the form that llmstxt.org sets out. */
export function llmsText(): string {
  const { heading, items } = privacy.offlineTest;
  const offlineTest = `${heading}. ${items.map(({ text }) => text).join(' ')}`;
  const limits = toolPages.map(({ path, name }) => `${name}: ${toolCopy(path).limits.slice(0, 2).join(' ')}`);
  const links = toolPages.map(({ path, name, formats }) => {
    const copy = toolCopy(path);
    const takes = formats.map(({ label }) => `.${label.toLowerCase()}`).join(', ');
    return `[${name}](${absoluteUrl(path)}): ${copy.support} Takes ${takes}. Free: ${copy.free.summary}. Paid: ${copy.paid.summary}.`;
  });

  const guideLinks = guides.map(({ path }) => {
    const { headline, support, plan } = guideCopy(path);
    return `[${headline}](${absoluteUrl(path)}): ${support} ${plan.join(' ')}`;
  });

  return `# ${site.name}

> ${home.headline}. ${home.support}

${bullets([privacy.support, offlineTest, pricingPage.free.text, `${planFacts} ${saleStatus()}`.trim()])}

### What the tools do not do

${bullets(limits)}

## Tools

${bullets(links)}

## ${guideWords.heading}

${bullets(guideLinks)}

## Prices and privacy

- [Prices in Markdown](${absoluteUrl('/pricing.md')}): what is free in each tool, what a plan adds and what it costs
- [Pricing page](${absoluteUrl('/pricing/')}): the same for people, and where a licence key goes
- [${privacy.meta.title}](${absoluteUrl('/privacy/')}): ${privacy.meta.description}

## About and terms

- [${about.headline}](${absoluteUrl('/about/')}): ${about.meta.description}
- [${terms.headline}](${absoluteUrl('/terms/')}): ${terms.meta.description}
`;
}

/** The pricing page as Markdown. */
export function pricingText(): string {
  const { free, toolsHeading, plansHeading, columnHeads, licensing, questions } = pricingPage;
  const status = saleStatus();
  const toolRows = tools.map(
    ({ id, name, path }) =>
      `| [${name}](${absoluteUrl(path)}) | ${pricingPage.tools[id].free.summary} | ${pricingPage.tools[id].paid.summary} |`,
  );
  const planRows = offers.map(
    (offer) => `| ${[planTitles[offer.plan], ...currencies.map((currency) => priceCell(offer, currency)), suitedTo[offer.plan]].join(' | ')} |`,
  );

  return `# ${site.name} pricing

${status === '' ? '' : `**${status}**\n\n`}${free.text}

## ${toolsHeading}

| Tool | ${columnHeads.free} | ${columnHeads.paid} |
|---|---|---|
${toolRows.join('\n')}

## ${plansHeading}

| Length | ${currencies.join(' | ')} | Suits |
|---|${'---|'.repeat(currencies.length)}---|
${planRows.join('\n')}

${planFacts} The pricing page shows rupees to a visitor in India and US dollars to everyone else.

## ${licensing.heading}

${bullets(licensing.items)}

## ${questions.heading}

${questions.items.map(({ question, answer }) => `### ${question}\n\n${answer}`).join('\n\n')}

The page for people is ${absoluteUrl('/pricing/')}. It was last changed on ${updatedOn('/pricing/')}.
`;
}

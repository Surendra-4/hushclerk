import type { Page } from '@playwright/test';
import { guides } from '../src/config/guides';
import { routes } from '../src/config/routes';
import { toolPages } from '../src/config/tools';
import { currencies, offers } from '../src/content/pricing';
import { updatedOn } from '../src/content/updated';
import { expect, test } from './helpers/test';

interface Block {
  '@context': string;
  '@type'?: string;
  [property: string]: unknown;
}

/** The structured data of the page, parsed. Fails if any of it does not parse. */
async function blocksOn(page: Page): Promise<Block[]> {
  const texts = await page.locator('script[type="application/ld+json"]').allTextContents();
  return texts.map((text) => JSON.parse(text) as Block);
}

/** The words of every element that `selector` finds, shown or folded away, as one reads them. */
const wordsOf = async (page: Page, selector: string): Promise<string[]> =>
  (await page.locator(selector).allTextContents()).map((text) => text.replace(/\s+/g, ' ').trim());

const kinds = (blocks: Block[]): (string | undefined)[] => blocks.map((block) => block['@type']).toSorted();

/** Whether a price can be paid: build-for-tests.ts gives every plan a checkout, but the year in dollars only. */
const paid = offers.flatMap(({ plan, name, prices }) =>
  currencies
    .filter((currency) => !prices[currency].provisional && (plan !== 'year' || currency === 'USD'))
    .map((currency) => [name, String(prices[currency].amount), currency]),
);
const pricesOf = (block: Block | undefined): unknown[] =>
  ((block?.offers ?? []) as Record<string, string>[]).map((offer) => [offer.name, offer.price, offer.priceCurrency]);

test('every page describes itself in data that parses, with its questions as it shows them', async ({ page }) => {
  for (const route of routes) {
    await page.goto(route);
    const blocks = await blocksOn(page);
    expect(blocks.map((block) => block['@context']), route).toEqual(blocks.map(() => 'https://schema.org'));

    const questions = await wordsOf(page, '.faq summary');
    const [faq, ...more] = blocks.filter((block) => block['@type'] === 'FAQPage');
    expect(more, route).toEqual([]);
    const said = (faq?.mainEntity ?? []) as { name: string; acceptedAnswer: { text: string } }[];
    expect(said.map(({ name }) => name), route).toEqual(questions);
    expect(said.map(({ acceptedAnswer }) => acceptedAnswer.text), route).toEqual(
      await wordsOf(page, '.faq details > p:not(.faq-source)'),
    );
  }
});

test('the home page has one block, which names the site and its publisher', async ({ page }) => {
  await page.goto('/');
  const [block, ...more] = await blocksOn(page);
  expect(more).toEqual([]);
  const graph = (block?.['@graph'] ?? []) as Record<string, unknown>[];
  expect(graph.map((part) => [part['@type'], part.name])).toEqual([
    ['WebSite', 'Hushclerk'],
    ['Organization', 'Hushclerk'],
  ]);
  expect(graph[0]?.url).toBe(await page.locator('link[rel="canonical"]').getAttribute('href'));
  // The picture that stands for the publisher is there to be fetched.
  const logo = await page.request.get(new URL(String(graph[1]?.logo)).pathname);
  expect(logo.status()).toBe(200);
});

for (const { path, name } of toolPages) {
  test(`${path} says of its tool what the page says`, async ({ page }) => {
    await page.goto(path);
    const blocks = await blocksOn(page);
    expect(kinds(blocks)).toEqual(['FAQPage', 'WebApplication']);
    const tool = blocks.find((block) => block['@type'] === 'WebApplication');

    expect(tool?.name).toBe(name);
    expect(tool?.url).toBe(await page.locator('link[rel="canonical"]').getAttribute('href'));
    expect([tool?.description]).toEqual(await wordsOf(page, '.lead'));
    expect(tool?.featureList).toEqual(await wordsOf(page, '.ticks:not([data-tone]) > li'));
    expect(tool?.dateModified).toBe(updatedOn(path));

    const [free] = (tool?.offers ?? []) as Record<string, string>[];
    expect(free?.price).toBe('0');
    expect([free?.description]).toEqual(await wordsOf(page, '.price-side:not([data-paid]) > p'));
    expect(pricesOf(tool).slice(1)).toEqual(paid);
  });
}

test('a guide says nothing of itself but its questions: the tool it shows describes itself on its own page', async ({ page }) => {
  for (const { path } of guides) {
    await page.goto(path);
    expect(kinds(await blocksOn(page)), path).toEqual(['FAQPage']);
  }
});

test('the pricing page describes the plan only where it can be paid for at a confirmed price', async ({ page }) => {
  await page.goto('/pricing/');
  const blocks = await blocksOn(page);
  expect(kinds(blocks)).toEqual(paid.length === 0 ? ['FAQPage'] : ['FAQPage', 'Product']);
  expect(pricesOf(blocks.find((block) => block['@type'] === 'Product'))).toEqual(paid);
});

test('a price in one currency does not run into the words before it, for whoever reads the text alone', async ({ page }) => {
  for (const [path, part] of [
    ['/pricing/', '.plans'],
    ['/pricing/', '.currency-line'],
    ['/olm-converter/', '.price-from'],
  ] as const) {
    await page.goto(path);
    const text = (await page.locator(part).textContent()) ?? '';
    expect(text, part).not.toMatch(/\S[$₹]\d|\S(?:From|Provisional) /);
  }
});

test('llms.txt and pricing.md are served as text, and every address in them leads somewhere', async ({ page, request }) => {
  await page.goto('/pricing/');
  await expect(page.locator('link[rel="alternate"][type="text/markdown"]')).toHaveAttribute('href', '/pricing.md');

  for (const file of ['/llms.txt', '/pricing.md']) {
    const response = await request.get(file);
    expect(response.status(), file).toBe(200);
    expect(response.headers()['content-type'], file).toMatch(/^text\/(?:plain|markdown)/);
    const text = await response.text();
    expect(text, file).toMatch(/^# Hushclerk/);
    if (file === '/pricing.md') for (const { prices } of offers) expect(text).toContain(`₹${prices.INR.amount.toLocaleString('en-IN')}`);

    const addresses = [...text.matchAll(/https?:\/\/[^\s)]+/g)].map(([address]) => new URL(address.replace(/\.$/, '')).pathname);
    expect(addresses.length, file).toBeGreaterThan(0);
    for (const path of new Set(addresses)) expect((await request.get(path)).status(), `${path} in ${file}`).toBe(200);
  }
});

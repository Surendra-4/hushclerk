import type { Page } from '@playwright/test';
import { owner } from '../src/config/owner';
import { routes } from '../src/config/routes';
// `test` itself fails a test whose page asked another origin for anything, or kept what the privacy page does not list.
import { expect, test } from './helpers/test';

/**
 * The pages about the site and its terms: that each is there, that its links lead where they say, that the
 * footer of every page offers both, and that the person who runs the site is named to machines without an
 * address for e-mail.
 */

const PAGES = [
  { path: '/about/', heading: 'About Hushclerk' },
  { path: '/terms/', heading: 'Terms of use' },
] as const;

/** The address of every link in the body of the page, as it is written there. */
const linksIn = (page: Page): Promise<string[]> =>
  page.locator('main a[href]').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));

const MAILTO = 'mailto:saisurendra.patthigulla@gmail.com';

for (const { path, heading } of PAGES) {
  test(`${path} answers with one heading and keeps nothing in the browser`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));

    const response = await page.goto(path, { waitUntil: 'networkidle' });
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText([heading]);
    await expect(page.locator('main .page-date time')).toHaveCount(1);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
    expect(errors).toEqual([]);
  });

  test(`${path} has links that lead where they say`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'networkidle' });
    const links = await linksIn(page);

    const internal = links.filter((href) => href.startsWith('/'));
    expect(internal.length).toBeGreaterThan(0);
    for (const href of internal) {
      expect(routes, href).toContain(href);
      expect((await page.request.get(href)).status(), href).toBe(200);
    }

    // The address for e-mail, shown as it is written to.
    expect(links.filter((href) => href.startsWith('mailto:'))).toEqual([MAILTO]);
    await expect(page.locator('main').getByRole('link', { name: owner.email, exact: true })).toHaveAttribute('href', MAILTO);

    // What leads to another site is a profile of the one who runs this one, on the page about it.
    const external = links.filter((href) => !href.startsWith('/') && !href.startsWith('mailto:'));
    expect(external).toEqual(path === '/about/' ? owner.profiles.map(({ url }) => url) : []);
    expect(external.filter((href) => !/^https:\/\/[^/]+\/.+/.test(href))).toEqual([]);
  });
}

test('the page about the site names who runs it and shows the profiles at the addresses given', async ({ page }) => {
  await page.goto('/about/', { waitUntil: 'networkidle' });
  const main = page.locator('main');
  await expect(main).toContainText('Sai Surendra Patthigulla, an individual developer based in India.');
  await expect(main).toContainText('I build and run this site on my own. It is not a company.');
  for (const [name, address] of [
    ['GitHub profile', 'https://github.com/Surendra-4'],
    ['LinkedIn profile', 'https://www.linkedin.com/in/sai-surendra-ai/'],
    ['X profile', 'https://x.com/initlayers'],
  ] as const) {
    await expect(main.getByRole('link', { name, exact: true })).toHaveAttribute('href', address);
  }
  await expect(main.getByRole('link', { name: 'privacy page', exact: true })).toHaveAttribute('href', '/privacy/');
  await expect(main.getByRole('link', { name: 'terms of use', exact: true })).toHaveAttribute('href', '/terms/');
});

test('the terms say who runs the site, whose law applies and who it is for, and ask nobody their age', async ({ page }) => {
  await page.goto('/terms/', { waitUntil: 'networkidle' });
  const main = page.locator('main');
  await expect(main).toContainText('This site is run by Sai Surendra Patthigulla, an individual based in India.');
  await expect(main).toContainText(
    'These terms are governed by the laws of India. If you are a consumer, this does not take away any protection that the mandatory laws of the country where you live give you',
  );
  await expect(main).toContainText('The site is for people aged 18 or over. By using it you confirm that you are at least 18.');
  await expect(main.locator('button, input, select, dialog')).toHaveCount(0);
  // The words that exclude a warranty stand out, in bold and not in capitals.
  const bold = main.locator('p strong', { hasText: 'merchantability and fitness for a particular purpose' });
  await expect(bold).toHaveCount(1);
  expect(await bold.evaluate((words) => Number(getComputedStyle(words).fontWeight))).toBeGreaterThanOrEqual(600);
  expect(await bold.innerText()).not.toBe((await bold.innerText()).toUpperCase());
  // A licence for a time is paid for, and never bought.
  expect(await main.innerText()).not.toMatch(/\bbuy(?:s|ing)?\b|\bbought\b/i);
});

test('the privacy page says who is responsible, what a visitor can ask for and where the host is', async ({ page }) => {
  await page.goto('/privacy/', { waitUntil: 'networkidle' });
  const main = page.locator('main');
  for (const heading of ['What the information is for', 'Where it is handled', 'Your rights', 'Who is responsible for this site']) {
    await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeVisible();
  }
  await expect(main).toContainText('belongs to Vercel Inc., a company in the United States that hosts it.');
  await expect(main).toContainText(`Grievance Officer: ${owner.name}, ${owner.email}.`);
  await expect(main.locator('a[href^="mailto:"]')).toHaveCount(2);
  for (const link of await main.locator('a[href^="mailto:"]').all()) await expect(link).toHaveAttribute('href', MAILTO);
  const said = main.locator('p', { hasText: 'decides how it handles information' });
  await expect(said).toContainText(`${owner.name}, an individual based in India, runs this site`);
  await said.getByRole('link', { name: 'about page', exact: true }).click();
  await expect(page).toHaveURL('/about/');
});

test('the footer of every page leads to the page about the site and to the terms', async ({ page }) => {
  for (const route of [...routes, '/no-such-page/']) {
    await page.goto(route);
    const footer = page.getByRole('contentinfo');
    for (const [name, path] of [
      ['About', '/about/'],
      ['Terms', '/terms/'],
    ] as const) {
      const link = footer.getByRole('link', { name, exact: true });
      await expect(link, `${name} on ${route}`).toBeVisible();
      await expect(link, `${name} on ${route}`).toHaveAttribute('href', path);
    }
  }
});

test('the structured data of the pages parses, names the person with the profiles, and holds no address for e-mail', async ({ page }) => {
  const blocksOn = async (path: string): Promise<Record<string, unknown>[]> => {
    await page.goto(path);
    const texts = await page.locator('script[type="application/ld+json"]').allTextContents();
    return texts.map((text) => JSON.parse(text) as Record<string, unknown>);
  };

  for (const route of routes) {
    expect(JSON.stringify(await blocksOn(route)), route).not.toContain(owner.email);
  }

  const [block, ...more] = await blocksOn('/about/');
  expect(more).toEqual([]);
  expect(block?.['@type']).toBe('AboutPage');
  expect(block?.url).toBe(await page.locator('link[rel="canonical"]').getAttribute('href'));
  expect(block?.mainEntity).toEqual({ '@type': 'Person', name: owner.name, sameAs: owner.profiles.map(({ url }) => url) });
  expect(await blocksOn('/terms/')).toEqual([]);
});

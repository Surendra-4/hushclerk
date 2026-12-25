import { guides } from '../src/config/guides';
import { routes } from '../src/config/routes';
import { pictureSize, sharingPicture } from '../src/config/sharing-picture';
import { toolById } from '../src/config/tools';
import { updatedOn } from '../src/content/updated';
import { expect, test } from './helpers/test';

// That no request leaves the origin is checked by `test` itself, for every test.
for (const route of routes) {
  test(`${route} loads cleanly`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));

    // Wait for the network to go quiet so that chunks loaded after `load`, and whatever they
    // request or log, are counted too.
    const response = await page.goto(route, { waitUntil: 'networkidle' });

    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/\S/);
    await expect(page.locator('h1')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

test('every page names itself as the original and gives a picture that it does not load', async ({ page, requests }) => {
  const meta = (property: string) => page.locator(`meta[property="${property}"]`);
  for (const route of routes) {
    await page.goto(route, { waitUntil: 'networkidle' });
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(new URL(canonical ?? '').pathname).toBe(route);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);

    // Whoever is sent the link fetches the picture from somewhere else, so its address has to be whole.
    const picture = (await meta('og:image').getAttribute('content')) ?? '';
    expect(picture).toBe(new URL(sharingPicture(route), canonical ?? '').href);
    await expect(meta('og:image:width')).toHaveAttribute('content', String(pictureSize.width));
    await expect(meta('og:image:height')).toHaveAttribute('content', String(pictureSize.height));
    await expect(meta('og:image:alt')).toHaveAttribute('content', await page.locator('h1').innerText());
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');

    const answer = await page.request.get(sharingPicture(route));
    expect(answer.headers()['content-type']).toBe('image/png');
  }
  expect(requests.filter((url) => new URL(url).pathname.startsWith('/og/'))).toEqual([]);
});

test('the page of a tool leads to its guide, in words that say it is a guide', async ({ page }) => {
  for (const guide of guides) {
    await page.goto(toolById(guide.tool).path);
    const link = page.locator('main').getByRole('link', { name: guide.howTo, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', guide.path);
    // Its own name alone, which is what the footer calls it, would read as a button of the tool.
    await expect(page.locator('main').getByRole('link', { name: guide.linkText, exact: true })).toHaveCount(0);
  }
});

test('the page for an unknown address stays out of search results', async ({ page }) => {
  const response = await page.goto('/no-such-page/');
  expect(response?.status()).toBe(404);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('link[rel="canonical"], meta[property="og:url"], meta[property="og:image"]')).toHaveCount(0);
});

test('every page but the home page says when it was last changed, and the sitemap says the same', async ({ page }) => {
  const sitemap = await (await page.request.get('/sitemap-0.xml')).text();
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc><lastmod>(\d{4}-\d{2}-\d{2})T00:00:00\.000Z<\/lastmod>/g)];
  expect(Object.fromEntries(listed.map(([, url, date]) => [new URL(url).pathname, date]))).toEqual(
    Object.fromEntries(routes.map((route) => [route, updatedOn(route)])),
  );

  for (const route of routes) {
    await page.goto(route);
    const said = page.locator('main .page-date time');
    if (route === '/') await expect(said).toHaveCount(0);
    else await expect(said).toHaveAttribute('datetime', updatedOn(route));
  }
});

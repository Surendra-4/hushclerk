import { routes } from '../src/config/routes';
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

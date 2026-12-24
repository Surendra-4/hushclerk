import { test } from './helpers/test';

test.fail('a page that requests another origin fails its test', async ({ page }) => {
  await page.goto('/');
  // The preview server also answers as localhost: another origin, on this same machine.
  await page.goto(page.url().replace('127.0.0.1', 'localhost'));
});

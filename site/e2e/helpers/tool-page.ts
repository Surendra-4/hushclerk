import { fileURLToPath } from 'node:url';
import type { FileChooser, Locator, Page } from '@playwright/test';
import { sampleUrl } from '../../src/ui/sample';
import { expect } from './test';

/** What the specs that go through all the tools have in common: the way into a tool, by its sample or by a file. */

export const fixture = (path: string): string => fileURLToPath(new URL(`../fixtures/${path}`, import.meta.url));

/** Loads the page and waits until the tool has taken over from the page as the server drew it. */
export async function openTool(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

export const trySample = (page: Page): Locator => page.getByRole('button', { name: /^Try (a )?sample/ });
export const workspace = (page: Page): Locator => page.locator('.workspace');

/** Waits until nothing on the page moves: the change to the workspace has ended, and no spinner turns. */
export async function still(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(({ playState }) => playState === 'running').length)).toBe(0);
}

/** Opens a tool's sample with its button and waits for the workspace. */
export async function openSample(page: Page, path: string): Promise<void> {
  await openTool(page, path);
  await trySample(page).click();
  await expect(workspace(page)).toBeVisible();
  // PayslipSplit goes on to look for the payslips, and brings what it found into view.
  if (path === '/payslip-splitter/') await expect(page.getByRole('button', { name: 'Split and download' })).toBeEnabled();
  await still(page);
}

/** Presses what opens the file dialog and picks `files` in it. */
export async function choose(page: Page, opener: Locator, files: Parameters<FileChooser['setFiles']>[0]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(files);
}

/** The button of the opening panel that asks for files. */
export const chooseButton = (page: Page): Locator => page.getByRole('button', { name: /^Choose (a file|files)$/ });

/** A file made up here, for a tool to refuse or to read. */
export const madeUp = (name: string, content: string | Uint8Array): { name: string; mimeType: string; buffer: Buffer } => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: typeof content === 'string' ? Buffer.from(content, 'latin1') : Buffer.from(content),
});

const isSampleUrl = ({ pathname }: URL): boolean => pathname.startsWith(sampleUrl(''));

/** Lets no sample through, and nothing else, until the function it returns is called. */
export async function refuseSamples(page: Page): Promise<() => Promise<void>> {
  await page.route(isSampleUrl, (route) => route.abort());
  return () => page.unroute(isSampleUrl);
}

/** Holds every sample back until the function it returns is called. */
export async function holdSamples(page: Page): Promise<() => Promise<void>> {
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(isSampleUrl, async (route) => {
    await held;
    // The page may have given the request up by then, which some browsers report as an error.
    await route.continue().catch(() => {});
  });
  return async () => {
    release();
    await page.unroute(isSampleUrl);
  };
}

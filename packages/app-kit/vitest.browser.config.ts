import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { playwright } from '@vitest/browser-playwright';
import type { Download, Page } from 'playwright';
import { defineConfig } from 'vitest/config';
import type { BrowserCommand } from 'vitest/node';

/**
 * The parts of this package that need a real DOM are tested in headless Chromium. The root config
 * runs every package's `tests/` under Node, so these tests live in `browser-tests/` and are run
 * with this config:
 *
 *   npx vitest run --config packages/app-kit/vitest.browser.config.ts
 *
 * The commands below run on the Node side, for what a page cannot do for itself: put real folders
 * on disk, answer the native file dialog, and read back a download.
 */

declare module 'vitest/browser' {
  interface BrowserCommands {
    /** Writes files (relative path to content) into a new folder on disk and returns its absolute path. */
    makeTree(files: Record<string, string>): Promise<string>;
    removeTree(tree: string): Promise<void>;
    /**
     * Waits for the page to open the native file dialog and answers it with these files, or with
     * one folder. Start it before the click that opens the dialog; it resolves once answered.
     */
    answerFileDialog(paths: string[]): Promise<void>;
    /** Starts waiting for a download; `receiveDownload` then resolves with it. */
    expectDownload(): Promise<void>;
    receiveDownload(): Promise<{ fileName: string; text: string }>;
  }
}

/** `.tmp` is neither synced nor committed. */
const scratchDir = (root: string): string => join(root, '.tmp', 'browser-tests');

const makeTree: BrowserCommand<[files: Record<string, string>]> = async ({ project }, files) => {
  const scratch = scratchDir(project.config.root);
  await mkdir(scratch, { recursive: true });
  const tree = await mkdtemp(join(scratch, 'tree-'));
  for (const [path, content] of Object.entries(files)) {
    const target = join(tree, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return tree;
};

const removeTree: BrowserCommand<[tree: string]> = async ({ project }, tree) => {
  // The page names what to delete, so make sure it is one of the folders made above.
  if (!resolve(tree).startsWith(scratchDir(project.config.root) + sep)) {
    throw new Error(`Not a folder made by makeTree: ${tree}`);
  }
  await rm(tree, { recursive: true });
};

/** Shorter than the test timeout, so that a dialog or download that never comes is what the test reports. */
const WAIT = { timeout: 10_000 };

const answerFileDialog: BrowserCommand<[paths: string[]]> = async ({ page }, paths) => {
  const dialog = await page.waitForEvent('filechooser', WAIT);
  await dialog.setFiles(paths);
};

const downloads = new WeakMap<Page, Promise<Download>>();

const expectDownload: BrowserCommand<[]> = ({ page }) => {
  downloads.set(page, page.waitForEvent('download', WAIT));
};

const receiveDownload: BrowserCommand<[]> = async ({ page }) => {
  const download = await downloads.get(page);
  if (download === undefined) throw new Error('Call expectDownload before the page starts the download');
  return { fileName: download.suggestedFilename(), text: await readFile(await download.path(), 'utf8') };
};

export default defineConfig({
  root: import.meta.dirname,
  test: {
    include: ['browser-tests/**/*.test.ts'],
    testTimeout: 30_000,
    expect: { poll: { timeout: 5_000 } },
    browser: {
      enabled: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' }],
      headless: true,
      screenshotFailures: false,
      // A machine that is busy swapping can need more than the default minute to start Chromium.
      connectTimeout: 180_000,
      commands: { makeTree, removeTree, answerFileDialog, expectDownload, receiveDownload },
    },
  },
});

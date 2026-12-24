/**
 * Screenshots of one page, for looking at a design without a browser at hand.
 *
 *   npm run shot -- /pricing/ [--viewport 1440x900]... [--out <folder>] [--base <url>]
 *
 * Saves two PNGs per viewport: what a visitor sees first, and the whole page.
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

interface Viewport {
  width: number;
  height: number;
}

function parseViewport(text: string): Viewport {
  const size = /^(\d+)x(\d+)$/.exec(text);
  if (size === null) throw new Error(`Expected a viewport such as 1440x900, got "${text}"`);
  return { width: Number(size[1]), height: Number(size[2]) };
}

/** "/" becomes "home", "/batch-replace/" becomes "batch-replace". */
function fileStem(pathname: string): string {
  return pathname.split('/').filter(Boolean).join('-') || 'home';
}

async function shoot(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      viewport: { type: 'string', multiple: true, default: ['1440x900', '390x844'] },
      out: { type: 'string', default: fileURLToPath(new URL('../.tmp/shots', import.meta.url)) },
      base: { type: 'string', default: 'http://127.0.0.1:47321' },
    },
  });
  const [path] = positionals;
  if (path === undefined || positionals.length > 1) {
    throw new Error('usage: shot <path> [--viewport 1440x900]... [--out <folder>] [--base <url>]');
  }
  const url = new URL(path, values.base);
  const viewports = values.viewport.map(parseViewport);
  await mkdir(values.out, { recursive: true });

  const browser = await chromium.launch();
  try {
    for (const viewport of viewports) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      // Wait for the network to go quiet so that islands and their chunks have arrived.
      const response = await page.goto(url.href, { waitUntil: 'networkidle' });
      if (response === null || !response.ok()) {
        throw new Error(`${url.href} answered ${response?.status() ?? 'nothing'}`);
      }
      await page.evaluate(async () => {
        await document.fonts.ready;
      });

      const stem = join(values.out, `${fileStem(url.pathname)}-${viewport.width}x${viewport.height}`);
      await page.screenshot({ path: `${stem}.png`, animations: 'disabled' });
      await page.screenshot({ path: `${stem}-full.png`, fullPage: true, animations: 'disabled' });
      console.log(`${stem}.png\n${stem}-full.png`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

try {
  await shoot();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

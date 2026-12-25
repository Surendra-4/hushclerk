/**
 * Draws the sharing picture of every page, after a change to a page's heading or to the template.
 *
 *   npm run og -w site
 *
 * Writes the PNGs to public/og, and to og-manifest.json, beside this script, a hash of what each one
 * was drawn from. A unit test compares the hashes with the pages as they are now.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createViteServer } from 'vitest/node';
import { routes } from '../src/config/routes';
import { pictureSize, sharingPicture } from '../src/config/sharing-picture';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The template reads the site's copy, which is written for Vite: Node alone cannot load it. */
async function loadTemplate(): Promise<typeof import('./og-template')> {
  const vite = await createViteServer({
    root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    return (await vite.ssrLoadModule('/scripts/og-template.ts')) as typeof import('./og-template');
  } finally {
    await vite.close();
  }
}

/** The part of the site's typeface that holds the Latin letters, as a style sheet that needs no server. */
async function typeface(): Promise<string> {
  const file = createRequire(import.meta.url).resolve('@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2');
  const data = (await readFile(file)).toString('base64');
  return `@font-face { font-family: 'Inter Variable'; font-weight: 100 900; src: url(data:font/woff2;base64,${data}); }`;
}

const { drawing, drawingHash } = await loadTemplate();
const inter = await typeface();
await mkdir(`${root}/public/og`, { recursive: true });

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: pictureSize });
  let total = 0;
  for (const path of routes) {
    await page.setContent(drawing(path));
    await page.addStyleTag({ content: inter });
    const { loaded, fits } = await page.evaluate(async () => {
      await document.fonts.ready;
      const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
      return {
        loaded: [...document.fonts].every(({ status }) => status === 'loaded'),
        fits: scrollWidth <= clientWidth && scrollHeight <= clientHeight,
      };
    });
    if (!loaded) throw new Error('The typeface did not load');
    if (!fits) throw new Error(`The heading of ${path} is too long for its picture`);
    const png = await page.screenshot({ path: `${root}/public${sharingPicture(path)}` });
    total += png.length;
    console.log(`public${sharingPicture(path)}  ${(png.length / 1024).toFixed(1)} kB`);
  }
  console.log(`${routes.length} pictures, ${(total / 1024).toFixed(1)} kB`);
} finally {
  await browser.close();
}

const manifest = Object.fromEntries(routes.map((path) => [path, drawingHash(path)]));
await writeFile(new URL('og-manifest.json', import.meta.url), `${JSON.stringify(manifest, null, 2)}\n`);

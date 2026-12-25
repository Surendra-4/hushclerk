/**
 * Makes the icons that cannot be an SVG from the one that is, public/favicon.svg, after a change to it.
 *
 *   npm run icons -w site
 *
 * favicon.ico is for search results, where Google shows no SVG, and for older browsers.
 * apple-touch-icon.png is for the home screen of an iPhone, which rounds the corners itself.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const inPublic = (name: string): URL => new URL(`../public/${name}`, import.meta.url);

/** An .ico file around finished PNGs. Every browser in use reads one that holds PNGs. */
function icoOf(pictures: readonly { side: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + pictures.length * 16);
  header.writeUInt16LE(1, 2); // An icon, not a cursor.
  header.writeUInt16LE(pictures.length, 4);
  let start = header.length;
  for (const [index, { side, png }] of pictures.entries()) {
    const entry = 6 + index * 16;
    header.writeUInt8(side, entry);
    header.writeUInt8(side, entry + 1);
    header.writeUInt16LE(1, entry + 4); // Colour planes.
    header.writeUInt16LE(32, entry + 6); // Bits per pixel.
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(start, entry + 12);
    start += png.length;
  }
  return Buffer.concat([header, ...pictures.map(({ png }) => png)]);
}

const svg = await readFile(inPublic('favicon.svg'), 'utf8');
/** The colour of the mark's tile: the first one in the file. */
const ground = /fill="(#[0-9a-f]{6})"/.exec(svg)?.[1];
if (ground === undefined) throw new Error('favicon.svg has no tile to take the colour from');

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const draw = async (side: number, background: string): Promise<Buffer> => {
    await page.setViewportSize({ width: side, height: side });
    await page.setContent(`<style>body { margin: 0; background: ${background}; } svg { display: block; }</style>${svg}`);
    return page.screenshot({ omitBackground: true });
  };

  const pictures: { side: number; png: Buffer }[] = [];
  for (const side of [16, 32, 48]) pictures.push({ side, png: await draw(side, 'transparent') });
  await writeFile(inPublic('favicon.ico'), icoOf(pictures));
  // See-through corners would come out black on the home screen, so the tile's colour fills them.
  await writeFile(inPublic('apple-touch-icon.png'), await draw(180, ground));
} finally {
  await browser.close();
}

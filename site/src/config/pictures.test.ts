import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { drawingHash } from '../../scripts/og-template';
import { routes } from './routes';
import { pictureSize, sharingPicture } from './sharing-picture';

const read = (path: string): Buffer => readFileSync(new URL(`../../${path}`, import.meta.url));

/** The size a PNG gives in its header. */
function pngSize(png: Buffer): { width: number; height: number } {
  if (png.toString('latin1', 1, 4) !== 'PNG') throw new Error('Not a PNG');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** The PNGs in an .ico file, by the size the file's directory gives them. */
function icoPictures(ico: Buffer): { listed: number; png: Buffer }[] {
  // Two zero bytes, the type (1 is an icon) and the number of pictures. Then 16 bytes on each.
  if (ico.readUInt32LE(0) !== 0x0001_0000) throw new Error('Not an icon file');
  return Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
    const entry = 6 + index * 16;
    const start = ico.readUInt32LE(entry + 12);
    return { listed: ico.readUInt8(entry), png: ico.subarray(start, start + ico.readUInt32LE(entry + 8)) };
  });
}

describe('the icons', () => {
  it('are in favicon.ico at the three sizes browsers and search engines take from it', () => {
    const pictures = icoPictures(read('public/favicon.ico'));
    expect(pictures.map(({ listed }) => listed)).toEqual([16, 32, 48]);
    expect(pictures.map(({ png }) => pngSize(png))).toEqual([16, 32, 48].map((side) => ({ width: side, height: side })));
  });

  it('include one of 180 pixels for the home screen of an iPhone', () => {
    expect(pngSize(read('public/apple-touch-icon.png'))).toEqual({ width: 180, height: 180 });
  });
});

describe('the sharing pictures', () => {
  it('are there for every page, at the size the pages give', () => {
    for (const path of routes) expect(pngSize(read(`public${sharingPicture(path)}`)), path).toEqual(pictureSize);
  });

  it('show what the pages say now', () => {
    const drawn = JSON.parse(read('scripts/og-manifest.json').toString()) as Record<string, string>;
    const outOfDate = routes.filter((path) => drawn[path] !== drawingHash(path));
    expect(
      outOfDate,
      'The heading of these pages, or the look of the pictures, has changed since their sharing pictures were drawn. ' +
        'Run "npm run og -w site" and commit the files it writes.',
    ).toEqual([]);
  });
});

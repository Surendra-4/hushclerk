import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guides } from '../../site/src/config/guides.ts';
import { toolPages } from '../../site/src/config/tools.ts';
import { GUIDE_PAGES, TOOL_PAGES } from '../lib/pages.js';
import { pagesModule } from '../scripts/pages.mjs';

describe('the names of the site’s pages', () => {
  it('are those of the site: run `node admin/scripts/pages.mjs` after it changes', () => {
    expect(readFileSync(new URL('../lib/pages.js', import.meta.url), 'utf8')).toBe(pagesModule());
  });

  it('cover every tool page and every guide', () => {
    expect(TOOL_PAGES).toEqual(toolPages.map(({ path, name }) => ({ path, name })));
    expect(GUIDE_PAGES).toEqual(guides.map(({ path, linkText }) => ({ path, name: linkText })));
  });
});

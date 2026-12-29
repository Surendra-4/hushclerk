/**
 * Writes lib/pages.js, the names of the site's tool pages and guides, from the two files of the site that hold
 * them. The admin page is deployed by itself, without the site's folder, so it carries a copy; tests/pages.test.ts
 * fails while the copy says something else than the site.
 *
 *   node admin/scripts/pages.mjs      (Node 22.18 or later, which reads TypeScript as it is)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { guides } from '../../site/src/config/guides.ts';
import { toolPages } from '../../site/src/config/tools.ts';

/** @param {readonly { path: string, name: string }[]} pages */
const lines = (pages) => pages.map(({ path, name }) => `  { path: ${JSON.stringify(path)}, name: ${JSON.stringify(name)} },`).join('\n');

export function pagesModule() {
  return `// Written by scripts/pages.mjs from site/src/config/tools.ts and guides.ts: run it again after either changes.
// tests/pages.test.ts fails while this file says something else than they do.

export const TOOL_PAGES = [
${lines(toolPages)}
];

export const GUIDE_PAGES = [
${lines(guides.map(({ path, linkText }) => ({ path, name: linkText })))}
];
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = new URL('../lib/pages.js', import.meta.url);
  writeFileSync(file, pagesModule());
  console.log(`Wrote ${fileURLToPath(file)}`);
}

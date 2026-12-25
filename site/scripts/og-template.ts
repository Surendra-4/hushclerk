/**
 * The drawing of a sharing picture: what a messenger or a social network shows beside a link to a
 * page. It is built from the site's own colours, icons and words, and scripts/og.ts turns it into a PNG.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { site } from '../src/config/site';
import { guides } from '../src/config/guides';
import { pictureSize } from '../src/config/sharing-picture';
import { type Tool, toolById, tools } from '../src/config/tools';
import { pageCopy } from '../src/content/page-copy';
import { privacyLine } from '../src/content/shared';
import { icons } from '../src/ui/icons';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const brandMark = read('../public/favicon.svg');
const tokens = read('../src/styles/tokens.css');

/** The first group of `pattern` in tokens.css. */
function inTokens(pattern: RegExp): string {
  const found = pattern.exec(tokens)?.[1];
  if (found === undefined) throw new Error(`Nothing in tokens.css matches ${pattern}`);
  return found;
}

const colour = (name: string): string => inTokens(new RegExp(`--${name}: (#[0-9a-f]{6});`));
const colourOf = (tool: Tool): string =>
  colour(inTokens(new RegExp(`\\[data-tool='${tool.id}'\\] \\{\\s*--accent: var\\(--([a-z]+)\\);`)));

const icon = (name: keyof typeof icons): string => `<svg class="icon" viewBox="0 0 24 24">${icons[name]}</svg>`;

const escaped = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

/** The tool that the page at `path` runs, or that it is a guide to. */
function toolOf(path: string): Tool | undefined {
  const guide = guides.find((one) => one.path === path);
  if (guide !== undefined) return toolById(guide.tool);
  return tools.find((one) => [one, ...one.companions].some((page) => page.path === path));
}

/** The picture for the page at `path`, as a web page of its size. The script adds the typeface. */
export function drawing(path: string): string {
  const copy = pageCopy[path];
  if (copy === undefined) throw new Error(`No page has the route ${path}`);
  const tool = toolOf(path);
  const tile = tool && `<span class="tile" style="background: ${colourOf(tool)}">${icon(tool.icon)}</span>`;

  return `<!doctype html>
<style>
  * { box-sizing: border-box; margin: 0; }
  body {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: ${pictureSize.width}px;
    height: ${pictureSize.height}px;
    padding: 72px;
    background: ${colour('bg')};
    color: ${colour('ink')};
    font-family: 'Inter Variable';
  }
  header { display: flex; flex: none; align-items: center; justify-content: space-between; height: 96px; }
  .brand { display: flex; align-items: center; gap: 16px; font-size: 40px; font-weight: 700; letter-spacing: -0.02em; }
  .brand svg { width: 56px; height: 56px; }
  .tile { display: grid; place-items: center; width: 96px; height: 96px; border-radius: 24px; color: #fff; }
  .tile .icon { width: 48px; height: 48px; }
  .icon { fill: none; stroke: currentcolor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
  h1 { font-size: 76px; font-weight: 700; line-height: 1.08; letter-spacing: -0.028em; text-wrap: balance; }
  p { display: flex; align-items: center; gap: 14px; margin-top: 32px; color: ${colour('ink-2')}; font-size: 30px; }
  p .icon { width: 36px; height: 36px; color: ${colour('success')}; }
</style>
<header><span class="brand">${brandMark}${site.name}</span>${tile ?? ''}</header>
<main><h1>${escaped(copy.headline)}</h1><p>${icon('laptop-check')}${privacyLine}</p></main>
`;
}

/** Changes with anything that would change the picture for the page at `path`. */
export function drawingHash(path: string): string {
  return createHash('sha256').update(drawing(path)).digest('hex').slice(0, 12);
}

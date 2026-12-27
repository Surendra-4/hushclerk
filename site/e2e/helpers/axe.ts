import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';

/**
 * The rules of WCAG 2.1, levels A and AA, as axe-core tags them, the few that 2.2 adds, and what axe-core calls
 * good practice: headings in order, landmarks with names of their own, nothing outside them. None is switched off.
 */
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** What breaks a rule on the page as it stands: the rule, the element and what is wrong with it, a line each. */
export async function brokenRules(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(RULES).analyze();
  return violations.flatMap(({ id, help, nodes }) =>
    nodes.map(({ target, any, all, none }) => {
      const reasons = [...any, ...all, ...none].map(({ message }) => message);
      return `${id} (${help}): ${target.join(' > ')}: ${reasons.join('; ')}`;
    }),
  );
}

/**
 * Text that is too faint for its ground: under 4.5 to 1, or 3 to 1 for large text. axe-core looks at
 * this too, but leaves out whatever is scrolled out of a box or lies behind something, which in a
 * workspace is most of it. This goes by the colours alone, and into the frame that shows a message. What is
 * switched off is let be, as it is in WCAG.
 */
export function faintText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (pen === null) throw new Error('No canvas to read colours with');
    pen.canvas.width = pen.canvas.height = 1;
    const read = new Map<string, readonly number[]>();
    /** A colour in whatever form the browser gives it, as red, green and blue from 0 to 255 and a share of cover. */
    const rgba = (colour: string): readonly number[] => {
      let parts = read.get(colour);
      if (parts === undefined) {
        pen.clearRect(0, 0, 1, 1);
        pen.fillStyle = colour;
        pen.fillRect(0, 0, 1, 1);
        const [red, green, blue, cover] = pen.getImageData(0, 0, 1, 1).data;
        parts = [red, green, blue, cover / 255];
        read.set(colour, parts);
      }
      return parts;
    };
    const over = (top: readonly number[], under: readonly number[], cover = top[3]): readonly number[] => [
      ...[0, 1, 2].map((part) => top[part] * cover + under[part] * (1 - cover)),
      1,
    ];
    const light = (colour: readonly number[]): number => {
      const [red, green, blue] = colour.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    /** What an element is drawn on, without a picture: every ground up to one that covers what is behind it. */
    const groundOf = (element: Element): readonly number[] => {
      const grounds: (readonly number[])[] = [];
      // Past the top of a frame's document comes the frame itself.
      const above = (at: Element): Element | null => at.parentElement ?? at.ownerDocument.defaultView?.frameElement ?? null;
      for (let at: Element | null = element; at !== null; at = above(at)) {
        const ground = rgba(getComputedStyle(at).backgroundColor);
        if (ground[3] === 0) continue;
        grounds.push(ground);
        if (ground[3] === 1) break;
      }
      return grounds.reduceRight((under, ground) => over(ground, under), [255, 255, 255, 1]);
    };

    const faint = new Set<string>();
    const nodes: Node[] = [];
    const inFrames = [...document.querySelectorAll('iframe')].flatMap(({ contentDocument }) => contentDocument?.body ?? []);
    for (const body of [document.body, ...inFrames]) {
      const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      while (texts.nextNode() !== null) nodes.push(texts.currentNode);
    }
    for (const node of nodes) {
      const text = node.textContent?.trim() ?? '';
      const element = node.parentElement;
      if (text === '' || element === null || !element.checkVisibility({ visibilityProperty: true })) continue;
      if (element.closest('script, style, noscript, .sr-only, .skip-link, option, :disabled, [aria-disabled="true"]') !== null) continue;
      const { color, fontSize, fontWeight } = getComputedStyle(element);
      let opacity = 1;
      for (let at: Element | null = element; at !== null; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
      const ground = groundOf(element);
      const ink = over(rgba(color), ground, rgba(color)[3] * opacity);
      const [dark, bright] = [light(ink), light(ground)].sort((a, b) => a - b);
      const ratio = (bright + 0.05) / (dark + 0.05);
      const size = Number.parseFloat(fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) {
        faint.add(`“${text.slice(0, 40)}” in ${element.tagName.toLowerCase()}.${element.className} has ${ratio.toFixed(2)} to 1`);
      }
    }
    return [...faint];
  });
}

/**
 * Lists, tables and parts of the page that a screen reader lists by name, and that have none. For some of
 * these axe-core has no rule, a grid among them.
 */
export function nameless(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const NAMED =
      '[role="grid"], [role="treegrid"], [role="listbox"], [role="region"], [role="group"], [role="menu"], [role="separator"], dialog[open], nav, aside, progress, iframe';
    const nameOf = (each: Element): string => {
      const by = (each.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter((id) => id !== '');
      if (by.length > 0) return by.map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
      return (each.getAttribute('aria-label') ?? each.getAttribute('title') ?? '').trim();
    };
    return [...document.querySelectorAll(NAMED)]
      .filter((each) => each.checkVisibility({ visibilityProperty: true }) && nameOf(each) === '')
      .map((each) => `${each.getAttribute('role') ?? each.tagName.toLowerCase()}.${each.getAttribute('class') ?? ''}`);
  });
}

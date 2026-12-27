import type { Locator, Page } from '@playwright/test';
import { expect } from './test';

/** A stop of the Tab key, as the page has it while it is there. */
export interface Stop {
  /** What it is, for a message: `button “Choose files”`. */
  what: string;
  /** What is wrong with it: it cannot be seen, or that it has the focus cannot. */
  wrong: string[];
  /** Whether it stands above the stop before it, and not in the next column. */
  upwards: boolean;
}

/** What has the focus now, or null when nothing on the page does. */
export function stopNow(page: Page): Promise<Stop | null> {
  return page.evaluate(() => {
    let at = document.activeElement;
    if (at === null || at === document.body || at === document.documentElement) return null;
    // A frame has the focus for what is inside it.
    const frame = at instanceof HTMLIFrameElement ? at.getBoundingClientRect() : null;
    const inside = at instanceof HTMLIFrameElement ? at.contentDocument?.activeElement : null;
    const shown = at;
    if (inside && inside !== inside.ownerDocument.body) at = inside;

    const own = at.getBoundingClientRect();
    const box = frame === null || at === shown ? own : new DOMRect(own.x + frame.x, own.y + frame.y, own.width, own.height);
    const view = at.ownerDocument.defaultView ?? window;
    const style = view.getComputedStyle(at);
    const wrong: string[] = [];

    if (!at.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || box.width < 2 || box.height < 2) {
      wrong.push('is not drawn');
    } else if (box.bottom <= 0 || box.right <= 0 || box.top >= innerHeight || box.left >= innerWidth) {
      wrong.push('is outside the window');
    } else {
      // Not all of it has to be in the clear, but some of it does: looked for in a net of points.
      const seen = [0.02, 0.25, 0.5, 0.75, 0.98].some((across) =>
        [0.1, 0.5, 0.9].some((down) => {
          const found = document.elementFromPoint(box.left + box.width * across, box.top + box.height * down);
          return found !== null && (shown.contains(found) || found.contains(shown) || found.closest('label')?.contains(shown) === true);
        }),
      );
      if (!seen) wrong.push('lies under something else');
    }

    const ring = Number.parseFloat(style.outlineWidth) >= 2 && style.outlineStyle !== 'none';
    const byFrame = [...document.querySelectorAll('.focus-frame')].some(
      (each) => each.contains(shown) && getComputedStyle(each, '::after').borderTopWidth === '2px',
    );
    // The link that covers a card shows its ring on the whole card.
    const byCover = getComputedStyle(at, '::after').outlineStyle !== 'none';
    if (!ring && !byFrame && !byCover) wrong.push('does not show that it has the focus');

    const label =
      at.getAttribute('aria-label') ??
      (at.getAttribute('aria-labelledby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
        .trim();
    const words = (label || (at as HTMLInputElement).labels?.[0]?.textContent || at.textContent || '').replaceAll(/\s+/g, ' ').trim();
    const kind = at.getAttribute('role') ?? at.tagName.toLowerCase();

    // Measured together: what stands between them may have scrolled in a box of its own.
    const last = window as unknown as { stopBefore?: Element };
    const before = last.stopBefore?.getBoundingClientRect();
    // The action that rides at the foot of a narrow window stands under all else, wherever it comes in the page.
    const rode = last.stopBefore?.closest('.side-actions') ?? null;
    const fromFoot = rode !== null && getComputedStyle(rode).position === 'sticky';
    last.stopBefore = shown;
    const upwards = before !== undefined && !fromFoot && before.width > 0 && box.bottom < before.top - 1 && box.left < before.right;
    return { what: `${kind} “${words.slice(0, 50)}”`, wrong, upwards };
  });
}

/**
 * Presses Tab, or Shift and Tab. Safari passes links by unless its settings say otherwise, and so does its
 * engine here. With Option held down it goes to them too, which is what its visitors do who want them.
 */
export async function pressTab(page: Page, key: 'Tab' | 'Shift+Tab' = 'Tab'): Promise<void> {
  await page.keyboard.press(inSafari(page) ? `Alt+${key}` : key);
}

const inSafari = (page: Page): boolean => page.context().browser()?.browserType().name() === 'webkit';

/** What has the focus. Safari's engine scrolls to it a moment after it has it, and is given half a second for that; the others none. */
async function stopSettled(page: Page): Promise<Stop | null> {
  let stop = await stopNow(page);
  if (!inSafari(page)) return stop;
  for (let tries = 0; tries < 10 && (stop?.wrong.length ?? 0) > 0; tries++) {
    await page.waitForTimeout(50);
    // Asked again of the same element, which is not above itself.
    stop = { ...((await stopNow(page)) ?? { what: '', wrong: [] }), upwards: stop?.upwards ?? false };
  }
  return stop;
}

/** Marks what the Tab key has been to, so that what it never came to can be told. */
async function markStop(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const been = ((window as unknown as { been?: Set<Element> }).been ??= new Set());
    const at = document.activeElement;
    if (at === null || been.has(at)) return false;
    been.add(at);
    return true;
  });
}

/** What can be pressed or filled in with the mouse and was not come to with the Tab key. */
const neverReached = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const been = (window as unknown as { been?: Set<Element> }).been ?? new Set();
    const wanted = 'a[href], button, input, select, textarea, summary, [tabindex="0"], [contenteditable]';
    return [...document.querySelectorAll<HTMLElement>(wanted)]
      .filter((each) => !been.has(each) && !each.matches(':disabled') && each.checkVisibility({ visibilityProperty: true }))
      // Left out on purpose: what stands inside a list that is one stop, and is worked with its keys.
      .filter((each) => each.tabIndex >= 0 || each.closest('[role="grid"], [role="treegrid"]') === null)
      .map((each) => `${each.tagName.toLowerCase()} “${(each.getAttribute('aria-label') ?? each.textContent).trim().slice(0, 50)}”`);
  });

/** More stops than any page has. A page that takes more than this keeps the visitor in it. */
const TOO_MANY = 400;

/**
 * Goes through the page with the Tab key from its top to its end, and returns everything that is wrong:
 * a stop that cannot be seen, or does not show that it has the focus, one that jumps back up the page, and
 * anything that can be pressed and was not come to.
 */
export async function wrongWithTabbing(page: Page): Promise<string[]> {
  const wrong: string[] = [];
  let before: Stop | null = null;
  let stops = 0;
  // The way past the header is the first stop of every page, wherever the focus was before. A browser draws
  // the ring for a key: Chrome goes by the last one pressed, so one is that does nothing, and Firefox is asked.
  await page.keyboard.press('Shift');
  await page.locator('.skip-link').evaluate((link: HTMLElement) => link.focus({ focusVisible: true } as FocusOptions));
  for (; stops < TOO_MANY; stops++) {
    if (stops > 0) await pressTab(page);
    const stop = await stopSettled(page);
    // Past the end the focus leaves the page, or comes round to its top.
    if (stop === null || !(await markStop(page))) break;
    wrong.push(...stop.wrong.map((what) => `${stop.what} ${what}`));
    if (before !== null && stop.upwards) {
      wrong.push(`${stop.what} comes after ${before.what}, and stands above it`);
    }
    before = stop;
  }
  if (stops === TOO_MANY) wrong.push('the end of the page is never reached');
  if (stops === 0) wrong.push('nothing can be reached');
  wrong.push(...(await neverReached(page)).map((what) => `${what} is never reached`));
  return wrong;
}

/** Presses Tab, or Shift and Tab, until `wanted` has the focus, as a visitor would who looks for it. */
export async function tabTo(page: Page, wanted: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab'): Promise<void> {
  const been: string[] = [];
  for (let presses = 0; presses < 150; presses++) {
    if (await wanted.evaluateAll((all) => all.some((each) => each === document.activeElement))) return;
    await pressTab(page, key);
    been.push((await stopNow(page))?.what ?? 'nothing');
  }
  throw new Error(`${wanted} was not reached with ${key}, which went to ${been.slice(0, 40).join(', ')}`);
}

/** The focus has to be on something that is in the page and can be seen: not lost with what had it. */
export async function expectFocusKept(page: Page, after: string): Promise<void> {
  await expect.poll(async () => (await stopNow(page))?.what ?? 'nothing', { message: `${after}: what has the focus` }).not.toBe('nothing');
}

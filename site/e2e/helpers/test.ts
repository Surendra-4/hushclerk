import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { kept } from '../../src/content/kept';
import { keptData, only } from './kept-data';

/** Schemes whose content is already in the browser: fetching one sends nothing anywhere. */
const LOCAL_SCHEMES = new Set(['about:', 'blob:', 'data:']);

/** How a page tells of an alert inside a status region. */
const NESTED = 'alert inside a status region: ';

/**
 * Looks for such an alert now, and from the first call on whenever the page changes. Each one is written to the
 * console as it is found, which outlasts the page, and all of this page's are returned.
 */
function watchForNestedAlerts(mark: string): string[] {
  const kept = window as unknown as { nestedAlerts?: { found: string[]; look: () => void } };
  if (kept.nestedAlerts === undefined) {
    // What is read out politely: a status region, an output, a log, and whatever else says that it is live. An
    // alert in one of these, or one of these in an alert, may be read twice.
    const polite = ':is([role="status"], output, [role="log"], [aria-live]:not([aria-live="off"]))';
    const selector = `${polite} [role="alert"], [role="alert"] ${polite}`;
    const told = new WeakSet<Element>();
    const found: string[] = [];
    const look = (): void => {
      for (const alert of document.querySelectorAll(selector)) {
        if (told.has(alert)) continue;
        told.add(alert);
        const where = `${location.pathname}: ${alert.textContent}`;
        found.push(where);
        console.debug(mark + where);
      }
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['role', 'aria-live'] });
    kept.nestedAlerts = { found, look };
  }
  kept.nestedAlerts.look();
  return kept.nestedAlerts.found;
}

function leavesOrigin(url: string, origin: string): boolean {
  const { protocol, origin: target } = new URL(url);
  return !LOCAL_SCHEMES.has(protocol) && target !== origin;
}

interface Fixtures {
  /** URL of every request and WebSocket the test's pages, frames and workers have opened so far. */
  requests: readonly string[];
  /** Every alert that has stood inside a part of a page that is read out politely: none may. */
  nestedAlerts: ReadonlySet<string>;
}

/**
 * Playwright's `test` with the product's promise built in: everything a test's pages request is
 * recorded, and the test fails if any of it went to an origin other than the site's own. It fails too
 * if the site has set a cookie, or kept anything in the browser that the privacy page does not list.
 * Import `test` from here in every spec; nothing else is needed for the checks to run.
 *
 * A request the Content-Security-Policy refuses never starts, so it is not recorded: it shows up
 * as a console error instead.
 *
 * Every page is watched, too, for an alert inside a part that is read out politely, such as a status region,
 * and for such a part inside an alert: a screen reader may read it twice. A failure is an alert and stands
 * by itself.
 */
export const test = base.extend<Fixtures>({
  requests: [
    async ({ context, baseURL, javaScriptEnabled }, use, testInfo) => {
      if (baseURL === undefined) throw new Error('The same-origin check needs `use.baseURL` in the Playwright config');
      const origin = new URL(baseURL).origin;
      const urls: string[] = [];

      context.on('request', (request) => urls.push(request.url()));
      // A WebSocket handshake is not reported as a request.
      context.on('page', (page) => page.on('websocket', (socket) => urls.push(socket.url())));

      await use(urls);

      expect(
        urls.filter((url) => leavesOrigin(url, origin)),
        `requests that left ${origin}`,
      ).toEqual([]);

      const listed = kept.map(({ key }) => key);
      for (const page of context.pages()) {
        // Only a page of the site can say, and a test that has failed may have left its page in any state.
        if (testInfo.errors.length > 0 || page.isClosed() || new URL(page.url()).origin !== origin) continue;
        const held = await keptData(page, javaScriptEnabled !== false);
        expect({ ...held, local: held.local.filter((name) => !listed.includes(name)) }, 'kept, and not on the list of the privacy page').toEqual(only([]));
      }
    },
    { auto: true },
  ],
  nestedAlerts: [
    async ({ context }, use) => {
      const found = new Set<string>();
      context.on('console', (message) => {
        if (message.text().startsWith(NESTED)) found.add(message.text().slice(NESTED.length));
      });
      // The page itself is watched and none of its frames: what stands in a frame is not seen. A script that is added
      // to every frame is also tried in the frame of a mail message, which may run none, and Chromium reports that
      // as an error of the page.
      const look = async (page: Page): Promise<void> => {
        // A page that has moved on or closed by now has nothing to say: its next one is watched when it loads.
        for (const where of await page.evaluate(watchForNestedAlerts, NESTED).catch(() => [])) found.add(where);
      };
      const watch = (page: Page): void => {
        page.on('domcontentloaded', () => void look(page));
      };
      context.pages().forEach(watch);
      context.on('page', watch);
      await use(found);
      // Asked once more, since what a page has just written to the console may not have arrived.
      await Promise.all(context.pages().map(look));
      expect([...found], 'alerts inside a status region').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

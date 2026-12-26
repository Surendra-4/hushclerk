import { test as base, expect } from '@playwright/test';
import { kept } from '../../src/content/kept';
import { keptData, only } from './kept-data';

/** Schemes whose content is already in the browser: fetching one sends nothing anywhere. */
const LOCAL_SCHEMES = new Set(['about:', 'blob:', 'data:']);

function leavesOrigin(url: string, origin: string): boolean {
  const { protocol, origin: target } = new URL(url);
  return !LOCAL_SCHEMES.has(protocol) && target !== origin;
}

interface Fixtures {
  /** URL of every request and WebSocket the test's pages, frames and workers have opened so far. */
  requests: readonly string[];
}

/**
 * Playwright's `test` with the product's promise built in: everything a test's pages request is
 * recorded, and the test fails if any of it went to an origin other than the site's own. It fails too
 * if the site has set a cookie, or kept anything in the browser that the privacy page does not list.
 * Import `test` from here in every spec; nothing else is needed for the checks to run.
 *
 * A request the Content-Security-Policy refuses never starts, so it is not recorded: it shows up
 * as a console error instead.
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
});

export { expect };

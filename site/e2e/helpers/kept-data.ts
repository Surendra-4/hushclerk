import type { Page } from '@playwright/test';

/** Everything a browser holds for the site, wherever a page could have put it. */
export interface KeptData {
  cookies: string[];
  local: string[];
  session: string[];
  databases: string[];
  caches: string[];
  serviceWorkers: number;
}

/** Nothing but what is under the names in `local`. */
export const only = (local: readonly string[]): KeptData => ({
  cookies: [],
  local: local.toSorted(),
  session: [],
  databases: [],
  caches: [],
  serviceWorkers: 0,
});

/** What the browser of `page`, which is on the site, holds for it. */
export async function keptData(page: Page): Promise<KeptData> {
  const inPage = await page.evaluate(async () => {
    // A test may have its browser keep no site data, which then throws for whoever asks.
    const names = (storage: () => Storage): string[] => {
      try {
        return Object.keys(storage());
      } catch {
        return [];
      }
    };
    return {
      local: names(() => localStorage).toSorted(),
      session: names(() => sessionStorage),
      databases: (await indexedDB.databases()).map(({ name }) => name ?? ''),
      caches: await caches.keys(),
      serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
    };
  });
  return { ...inPage, cookies: (await page.context().cookies()).map(({ name }) => name) };
}

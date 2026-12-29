import type { Page } from '@playwright/test';

/**
 * What a strict screen reader would read out by itself: each change inside a live region that was in the
 * page before the change, and each alert as it appears. A status that arrives with its words in it is
 * noted as missed, since not every screen reader reads it, and so is anything said in a part of the page
 * that is marked as busy.
 *
 * The words are noted as they are drawn and judged a moment later, when what belongs with them has been drawn
 * too. A panel may have gone again by then: WebKit can hold a timer back for half a second.
 */
export interface Said {
  words: string;
  how: 'said' | 'alert' | 'missed';
}

/** Listens from before the page is there. The function it returns gives what was said since it was asked last. */
export async function listen(page: Page): Promise<() => Promise<Said[]>> {
  await page.addInitScript(() => {
    const said: { words: string; how: 'said' | 'alert' | 'missed' }[] = [];
    (window as unknown as { said: typeof said }).said = said;
    const LIVE = '[role="status"], [role="alert"], [role="log"], [aria-live]';
    /** The live regions known from before, each with what it last said. */
    const known = new Map<Element, string>();
    const wordsOf = (region: Element): string => (region as HTMLElement).innerText.replaceAll(/\s+/g, ' ').trim();
    const isAlert = (region: Element): boolean => region.getAttribute('role') === 'alert' || region.getAttribute('aria-live') === 'assertive';

    /** The words that have come since they were last judged, and whether their region was there before them. */
    const noted = new Map<Element, { words: string; there: boolean }>();

    const note = (): void => {
      for (const region of document.querySelectorAll(LIVE)) {
        const words = wordsOf(region);
        const before = known.get(region);
        known.set(region, words);
        if (words === '' || words === before) continue;
        // The page as the server drew it, and what hydration makes of it, is read with the page.
        if (document.readyState !== 'complete') continue;
        noted.set(region, { words, there: noted.get(region)?.there ?? before !== undefined });
      }
      for (const region of known.keys()) if (!region.isConnected) known.delete(region);
    };
    const judge = (): void => {
      for (const [region, { words, there }] of noted) {
        if (region.getAttribute('aria-live') === 'off') continue;
        // What is inside another region is said by that one, or by itself where it is an alert.
        const outer = region.parentElement?.closest(LIVE) ?? null;
        if (outer !== null && !isAlert(region)) continue;
        if (region.closest('[aria-busy="true"]') !== null) said.push({ words, how: 'missed' });
        else if (isAlert(region)) said.push({ words, how: 'alert' });
        else if (!there && document.querySelector(`[aria-describedby~="${CSS.escape(region.id)}"]`) !== null) {
          // The line under a button that describes it, drawn together with it: heard as the focus comes to the button.
          continue;
        } else if (there) said.push({ words, how: 'said' });
        // A heading or a line that says how things stand, and is live for when that changes, is no message as it comes.
        else if (region.getAttribute('role') === 'status') said.push({ words, how: 'missed' });
      }
      noted.clear();
    };
    let due = false;
    new MutationObserver(() => {
      note();
      if (due) return;
      due = true;
      setTimeout(() => {
        due = false;
        judge();
      });
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-live', 'hidden'] });
  });
  let from = 0;
  return async () => {
    const all = await page.evaluate(async () => {
      // What has just been drawn is listened to a moment later.
      await new Promise((resolve) => setTimeout(resolve, 50));
      return (window as unknown as { said: { words: string; how: 'said' | 'alert' | 'missed' }[] }).said;
    });
    const news = all.slice(from);
    from = all.length;
    return news;
  };
}

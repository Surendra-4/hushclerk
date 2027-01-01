import type { Page } from '@playwright/test';

/**
 * What a strict screen reader would read out by itself: each change inside a live region that was in the
 * page before the change, and each alert as it appears. A status that arrives with its words in it is
 * noted as missed, since not every screen reader reads it, and so is anything said in a part of the page
 * that is marked as busy.
 *
 * A browser tells a screen reader what has changed between tasks, as it draws the page, and never in the
 * middle of a task. So the words are read once the task that brought them has ended: at a message the
 * listener sends itself as they come, or at the next frame if that comes first, and not at a timer, which
 * WebKit can hold back for half a second. Words that are gone again within their task are not heard. A
 * region counts as there before its words where it was in the page when a frame was drawn before they came.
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
    const wordsOf = (region: Element): string => (region as HTMLElement).innerText.replaceAll(/\s+/g, ' ').trim();
    const isAlert = (region: Element): boolean => region.getAttribute('role') === 'alert' || region.getAttribute('aria-live') === 'assertive';

    /** How many frames have been drawn, and the live regions that were in the page at one, each with the first. */
    let frames = 0;
    const drawnIn = new Map<Element, number>();
    /** The frames that had been drawn at the latest change to the page. */
    let changedAt = 0;
    /** The words each live region had at the end of the last task that changed the page. */
    const known = new Map<Element, string>();

    const judge = (region: Element, words: string, there: boolean): void => {
      if (region.getAttribute('aria-live') === 'off') return;
      // What is inside another region is said by that one, or by itself where it is an alert.
      const outer = region.parentElement?.closest(LIVE) ?? null;
      if (outer !== null && !isAlert(region)) return;
      if (region.closest('[aria-busy="true"]') !== null) said.push({ words, how: 'missed' });
      else if (isAlert(region)) said.push({ words, how: 'alert' });
      else if (!there && document.querySelector(`[aria-describedby~="${CSS.escape(region.id)}"]`) !== null) {
        // The line under a button that describes it, drawn together with it: heard as the focus comes to the button.
        return;
      } else if (there) said.push({ words, how: 'said' });
      // A heading or a line that says how things stand, and is live for when that changes, is no message as it comes.
      else if (region.getAttribute('role') === 'status') said.push({ words, how: 'missed' });
    };

    /** Whether a task has changed the page since the live regions were last read. */
    let due = false;
    /** Reads the live regions once a task has changed the page: at its message, or before the next frame is drawn. */
    const read = (): void => {
      if (!due) return;
      due = false;
      for (const region of document.querySelectorAll(LIVE)) {
        const words = wordsOf(region);
        const before = known.get(region);
        known.set(region, words);
        if (words === '' || words === before) continue;
        // The page as the server drew it, and what hydration makes of it, is read with the page.
        if (document.readyState !== 'complete') continue;
        judge(region, words, (drawnIn.get(region) ?? Infinity) <= changedAt);
      }
      for (const region of known.keys()) if (!region.isConnected) known.delete(region);
    };

    // What is in the page as a frame is drawn is there for a screen reader from then on.
    const draw = (): void => {
      read();
      frames++;
      const regions = new Set(document.querySelectorAll(LIVE));
      for (const region of drawnIn.keys()) if (!regions.has(region)) drawnIn.delete(region);
      for (const region of regions) if (!drawnIn.has(region)) drawnIn.set(region, frames);
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);

    // A message sent in the course of a task comes once that task has ended.
    const endOfTask = new MessageChannel();
    endOfTask.port1.onmessage = read;
    new MutationObserver(() => {
      changedAt = frames;
      if (due) return;
      due = true;
      endOfTask.port2.postMessage(null);
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-live', 'hidden', 'role'],
    });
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

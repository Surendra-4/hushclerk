import type { Page } from '@playwright/test';

/**
 * What a strict screen reader would read out by itself: each change inside a live region that was in the
 * page before the change, and each alert as it appears. A status that arrives with its words in it is
 * noted as missed, since not every screen reader reads it, and so is anything said in a part of the page
 * that is marked as busy.
 *
 * A browser tells a screen reader what has changed between tasks, as it draws the page, and never in the
 * middle of a task. So the words are read after the task that brought them, at whichever comes first of
 * two: a message the listener sends itself as they come, which comes after that task though other tasks
 * may come before it (in WebKit even a zero timer set after it), and the next frame, once the page's own
 * frame callbacks and the layout are done. Words that are gone again by then are not heard, and those that
 * come and go within one task never are. A region counts as there before its words where it was in the page
 * when a frame was drawn before they came.
 */
export interface Said {
  words: string;
  how: 'said' | 'alert' | 'missed';
}

/** Listens from before the page is there. The function it returns gives what was said since it was asked last. */
export async function listen(page: Page): Promise<() => Promise<Said[]>> {
  await page.addInitScript(() => {
    const said: { words: string; how: 'said' | 'alert' | 'missed' }[] = [];
    const LIVE = '[role="status"], [role="alert"], [role="log"], [aria-live]';
    const wordsOf = (region: Element): string => (region as HTMLElement).innerText.replaceAll(/\s+/g, ' ').trim();
    const isAlert = (region: Element): boolean => region.getAttribute('role') === 'alert' || region.getAttribute('aria-live') === 'assertive';
    // The browser's own, whatever a test does to the page's later.
    const nextFrame = window.requestAnimationFrame.bind(window);

    /** The live regions that were in the page when the last frame was drawn. */
    let drawn = new Set<Element>();
    /** The words each live region had when the regions were last read. */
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

    /** Whether the page has changed since the live regions were last read. */
    let due = false;
    /** What waits for them to be read. */
    const waiting: (() => void)[] = [];
    /** Reads the live regions, where the page has changed since: every change came after the last frame was drawn. */
    const read = (): void => {
      if (due) {
        due = false;
        for (const region of document.querySelectorAll(LIVE)) {
          const words = wordsOf(region);
          const before = known.get(region);
          known.set(region, words);
          if (words === '' || words === before) continue;
          // The page as the server drew it, and what hydration makes of it, is read with the page.
          if (document.readyState !== 'complete') continue;
          judge(region, words, drawn.has(region));
        }
        for (const region of known.keys()) if (!region.isConnected) known.delete(region);
      }
      for (const done of waiting.splice(0)) done();
    };
    Reflect.set(window, 'saidSoFar', () => new Promise<typeof said>((resolve) => (due ? waiting.push(() => resolve(said)) : resolve(said))));

    // A frame is drawn after the page's frame callbacks and the layout. A region newly watched for its size is told of
    // in that same frame, after both: what is in the page then is drawn with it, and there for a screen reader after.
    const sized = new ResizeObserver(() => {
      read();
      drawn = new Set(document.querySelectorAll(LIVE));
    });
    const frame = (): void => {
      nextFrame(frame);
      // The page's root, which is not there yet as this script runs.
      const root = document.documentElement;
      if (root === null) return;
      sized.unobserve(root);
      sized.observe(root);
    };
    nextFrame(frame);

    // A message sent in the course of a task comes after that task has ended.
    const afterTask = new MessageChannel();
    afterTask.port1.onmessage = read;
    new MutationObserver(() => {
      if (due) return;
      due = true;
      afterTask.port2.postMessage(null);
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
      // What has just been drawn is listened to a moment later, once the listener has read what changed by then.
      await new Promise((resolve) => setTimeout(resolve, 50));
      return (Reflect.get(window, 'saidSoFar') as () => Promise<Said[]>)();
    });
    const news = all.slice(from);
    from = all.length;
    return news;
  };
}

import type { Page } from '@playwright/test';

/**
 * Holds back everything the page puts off until after it has been drawn, from before it is loaded: the effects
 * that a screen runs only then. Between the drawing and those lies a moment in which files can arrive, too short
 * to meet by chance. The function it returns lets them run.
 *
 * Preact runs them after a frame, or without one after 35 ms (RAF_TIMEOUT in preact/hooks), and both are held
 * here by that number. A test that passes because the effects ran early tests nothing, so the function fails where
 * no timer of 35 ms was held: then Preact waits another time, and the number here is to be that one.
 */
export async function holdEffects(page: Page): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const held: (() => void)[] = [];
    let isHolding = true;
    const frame = requestAnimationFrame.bind(window);
    const timer = setTimeout.bind(window);
    window.requestAnimationFrame = (callback) => (isHolding ? held.push(() => frame(callback)) : frame(callback));
    // Preact waits this long for a frame before it goes on without one.
    const PREACT_WAITS = 35;
    let timers = 0;
    Reflect.set(window, 'setTimeout', (callback: () => void, delay?: number, ...rest: unknown[]) => {
      if (!isHolding || delay !== PREACT_WAITS) return timer(callback, delay, ...rest);
      timers++;
      return held.push(callback);
    });
    Reflect.set(window, 'letEffectsRun', () => {
      if (timers === 0) throw new Error(`No timer of ${PREACT_WAITS} ms was held: the effects may have run already.`);
      isHolding = false;
      for (const run of held.splice(0)) run();
    });
  });
  return () => page.evaluate(() => Reflect.get(window, 'letEffectsRun')());
}

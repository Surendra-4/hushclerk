import type { Page } from '@playwright/test';

/**
 * Holds back everything the page puts off until after it has been drawn, from before it is loaded: the effects
 * that a screen runs only then. Between the drawing and those lies a moment in which files can arrive, too short
 * to meet by chance. The function it returns lets them run.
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
    Reflect.set(window, 'setTimeout', (callback: () => void, delay?: number, ...rest: unknown[]) =>
      isHolding && delay === PREACT_WAITS ? held.push(callback) : timer(callback, delay, ...rest),
    );
    Reflect.set(window, 'letEffectsRun', () => {
      isHolding = false;
      for (const run of held.splice(0)) run();
    });
  });
  return () => page.evaluate(() => Reflect.get(window, 'letEffectsRun')());
}

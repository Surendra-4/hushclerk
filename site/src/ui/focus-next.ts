import { pressedByKey } from './pressed-by-key';

/** How many moves of the focus wait for the page to be drawn. */
let waiting = 0;

/** Whether the keys are on their way somewhere. Nothing else then takes them. */
export const focusPending = (): boolean => waiting > 0;

/**
 * For a button that goes away as it is pressed and would take the focus with it: once the page has been
 * drawn anew, the focus goes to `next`, which is where the visitor goes on. After a press with the mouse
 * or a finger nothing is done: there the next press says where to go on.
 */
export function focusNext(next: () => HTMLElement | null | undefined): void {
  if (!pressedByKey()) return;
  waiting++;
  requestAnimationFrame(() => {
    waiting--;
    if (document.activeElement === document.body) next()?.focus({ preventScroll: true });
  });
}

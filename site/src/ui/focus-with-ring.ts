/**
 * Moves the focus to where the visitor goes on, and shows the ring there. Firefox draws none on
 * what a script or the browser itself focuses after a mouse click, where Chrome and Safari do.
 *
 * It is for those places only: focus that lands on a list or a button the visitor has just worked
 * with the mouse has no ring in any browser, and goes there with a plain `focus()`.
 */
export function focusWithRing(element: Element | null | undefined): void {
  if (!(element instanceof HTMLElement) || element.matches(':focus-visible')) return;
  // An element that has the focus already is left as it is, without a ring: it has to lose it first.
  if (element === document.activeElement) element.blur();
  element.focus({ preventScroll: true, focusVisible: true });
}

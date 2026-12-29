/** How often the visitor has pressed a key, or pressed on the page. */
let presses = 0;

if (typeof window !== 'undefined') {
  const count = (event: Event): void => {
    // A key that is held comes again and again, and is one press.
    if (!(event instanceof KeyboardEvent && event.repeat)) presses++;
  };
  for (const type of ['keydown', 'pointerdown']) window.addEventListener(type, count, { capture: true, passive: true });
}

/** How many presses had been counted when what is being handed over now was asked for, where that was a while ago. */
let askedThen: number | undefined;

/**
 * For what is asked for a while before the tool is handed it, such as a sample, which is fetched first. Call
 * this at the press that asks, and what it returns with the hand-over: a lateFocus() made in the course of
 * that counts from the press.
 */
export function askedNow(): (handOver: () => void) => void {
  const then = presses;
  return (handOver) => {
    askedThen = then;
    try {
      handOver();
    } finally {
      askedThen = undefined;
    }
  };
}

/** Says whether a focus move may still be made. `ours` are the places where the tool may have put the focus itself. */
export type MayFocus = (...ours: (Element | null | undefined)[]) => boolean;

/**
 * For a move of the focus that comes once something has been read or made, which may be long after it was asked
 * for. A visitor who has meanwhile pressed a key, pressed on the page or put the focus somewhere has a place of
 * their own, and keeps it.
 *
 * Call this as the thing is asked for. What it returns says, when the thing has come, whether the focus may be
 * moved to it: nothing has been pressed since, and nothing has the focus but what stands in one of `ours`, where
 * the tool may have put it itself.
 */
export function lateFocus(): MayFocus {
  const then = askedThen ?? presses;
  return (...ours) => {
    const at = document.activeElement;
    return presses === then && (at === null || at === document.body || ours.some((part) => part?.contains(at) === true));
  };
}

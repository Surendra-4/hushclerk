/** How often the visitor has clicked or tapped on the page. */
let clicks = 0;
/** What the last of those was on, for as long as that is where the visitor is: until a key, or a move of the focus. */
let clicked: EventTarget | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener(
    'click',
    ({ detail, target }) => {
      // A key on a button is told as a click too, with no count.
      if (detail === 0) return;
      clicks++;
      clicked = target;
    },
    { capture: true, passive: true },
  );
  const forget = (): void => {
    clicked = null;
  };
  for (const type of ['keydown', 'focusin']) window.addEventListener(type, forget, { capture: true, passive: true });
}

/** Whether something is still in the page and drawn: not removed, and not hidden with the part it stood in. */
const shown = (what: EventTarget | null): boolean => what instanceof Element && what.getClientRects().length > 0;

/** Whether nothing has the focus, or only something that has gone, as the button of a panel does. */
export function focusIsNowhere(): boolean {
  const at = document.activeElement;
  return at === null || at === document.body || !shown(at);
}

/** How many clicks had been counted when what is being handed over now was asked for, where that was a while ago. */
let askedThen: number | undefined;

/**
 * For what is asked for a while before the tool is handed it, such as a sample, which is fetched first. Call
 * this as it is asked for, and what it returns with the hand-over: a lateFocus() made in the course of that
 * counts from the asking.
 */
export function askedNow(): (handOver: () => void) => void {
  const then = clicks;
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
 * for. Where the focus is nowhere by then, what has come takes it, whatever keys were pressed meanwhile. Whoever
 * has put it on something that is still there keeps it, and so does whoever has since clicked on something that
 * is still there, a heading say, which takes no focus and is where they are all the same: until they press a key
 * or the focus is put somewhere.
 *
 * Call this as the thing is asked for, and what it returns when the thing has come.
 */
export function lateFocus(): MayFocus {
  const then = askedThen ?? clicks;
  return (...ours) => {
    if (!focusIsNowhere()) return ours.some((part) => part?.contains(document.activeElement) === true);
    return clicks === then || !shown(clicked);
  };
}

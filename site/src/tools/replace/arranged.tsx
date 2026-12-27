import type { RefObject, VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { useSideBySide } from '../../ui/into-view';

/** Notes which control has the focus, and what is selected in it. The function it returns gives both back. */
function holdFocus(): () => void {
  const held = document.activeElement;
  if (!(held instanceof HTMLElement) || held === document.body) return () => {};
  const field = held instanceof HTMLInputElement || held instanceof HTMLTextAreaElement ? held : null;
  const [start, end, direction] = [field?.selectionStart, field?.selectionEnd, field?.selectionDirection];
  return () => {
    if (!held.isConnected) return;
    if (document.activeElement !== held) {
      held.focus({ preventScroll: true });
      if (typeof start === 'number' && typeof end === 'number') field?.setSelectionRange(start, end, direction ?? undefined);
    }
    // The page has been laid out anew around it.
    held.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  };
}

export interface ArrangedProps {
  /** What both parts stand in. */
  within: RefObject<HTMLElement | null>;
  work: VNode;
  settings: VNode;
}

/**
 * The files and matches with the settings beside them. On a narrow screen the settings stand over the
 * files, and so they do for the Tab key and for a screen reader.
 *
 * Crossing that width, as a tablet does that is turned on its side, moves one of the two in the page. A
 * browser takes the focus from what is moved and scrolls it back to its top, so both are given back: a
 * visitor in the middle of a word goes on typing it.
 */
export function Arranged({ within, work, settings }: ArrangedProps) {
  const giveFocusBack = useRef<(() => void) | undefined>(undefined);
  const scrolled = useRef(new Map<Element, { top: number; left: number }>());
  const beside = useSideBySide(() => {
    if (within.current?.contains(document.activeElement)) giveFocusBack.current = holdFocus();
  });

  useEffect(() => {
    const whole = within.current;
    const note = ({ target }: Event): void => {
      // In a narrow window the settings do not scroll by themselves. Where they stood is kept for when they do again.
      if (!(target instanceof Element) || target.scrollHeight <= target.clientHeight) return;
      scrolled.current.set(target, { top: target.scrollTop, left: target.scrollLeft });
    };
    // A scroll does not rise through the page, but it can be heard on its way down.
    whole?.addEventListener('scroll', note, { capture: true, passive: true });
    return () => whole?.removeEventListener('scroll', note, { capture: true });
  }, []);

  useLayoutEffect(() => {
    for (const [box, { top, left }] of scrolled.current) {
      if (box.isConnected) box.scrollTo({ top, left, behavior: 'instant' });
      else scrolled.current.delete(box);
    }
    giveFocusBack.current?.();
    giveFocusBack.current = undefined;
  }, [beside]);

  return <>{beside ? [work, settings] : [settings, work]}</>;
}

import { useEffect, useState } from 'preact/hooks';

/** From this width up the settings stand beside the work; below it they come under or over it. */
export const SIDE_BY_SIDE = '(min-width: 62rem)';

/**
 * Whether the settings stand beside the work now. For a workspace, which is drawn in the browser only.
 * `before` is called when that changes, while everything is still in its old place.
 */
export function useSideBySide(before?: () => void): boolean {
  const [beside, setBeside] = useState(() => matchMedia(SIDE_BY_SIDE).matches);
  useEffect(() => {
    const query = matchMedia(SIDE_BY_SIDE);
    const follow = (): void => {
      before?.();
      setBeside(query.matches);
    };
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, []);
  return beside;
}

/**
 * Brings a part of the settings into view when it appears there. In a narrow window the action rides
 * at the foot over whatever is scrolled under it, as tall as its words make it: the part stops clear
 * of it. Where nothing rides there, the room the settings end with, which is in the stylesheet, is kept.
 * Until something else is brought into view, the part is then kept there as keepInView says.
 */
export function bringIntoView(part: HTMLElement): void {
  const action = part.closest('.workspace')?.querySelector<HTMLElement>('.side-actions') ?? null;
  const rides = action !== null && getComputedStyle(action).position === 'sticky';
  part.style.scrollMarginBlockEnd = rides ? `${action.offsetHeight}px` : '';
  part.scrollIntoView({ block: 'nearest' });
  letGo?.();
  letGo = keepInView(part);
}

/** Stops keeping the part that was brought into view last, where one is kept. */
let letGo: (() => void) | undefined;

/**
 * Keeps a part of the settings in view as their room changes, which it does as the page is scrolled and
 * as the window changes its size. The settings scroll in themselves beside the work: with less room, what
 * stood at their end would slide under the action below them. It ends once the visitor has scrolled them,
 * or another part is brought into view. Only the settings are scrolled, never the page. Returns the way
 * to end it, or nothing where the part stands in nothing that scrolls like that.
 */
function keepInView(part: HTMLElement): (() => void) | undefined {
  const settings = part.closest<HTMLElement>('.side-scroll, .side-actions');
  if (settings === null) return undefined;
  let room = settings.clientHeight;
  /** Where the settings were left, by bringing the part into view or by keeping it there. */
  let left = settings.scrollTop;

  const resized = new ResizeObserver(() => {
    if (!part.isConnected || settings.clientHeight === room) return;
    room = settings.clientHeight;
    showIn(settings, part);
    left = settings.scrollTop;
  });
  const scrolled = (): void => {
    const now = settings.scrollTop;
    // With more room, or less in them, the browser itself moves settings that were scrolled to their end.
    const movedBack = now < left && now >= settings.scrollHeight - settings.clientHeight - 1;
    // Anything else that moved them was the visitor.
    if (!movedBack && Math.abs(now - left) > 1) end();
    else left = now;
  };
  const end = (): void => {
    resized.disconnect();
    settings.removeEventListener('scroll', scrolled);
  };
  resized.observe(settings);
  settings.addEventListener('scroll', scrolled, { passive: true });
  return end;
}

/** Scrolls the settings by as little as shows the part whole: from its top, where they have less room than it takes. */
function showIn(settings: HTMLElement, part: HTMLElement): void {
  const [frame, box] = [settings.getBoundingClientRect(), part.getBoundingClientRect()];
  /** How far the part reaches below the foot of the settings, and how far below their head it starts. */
  const under = box.bottom + parseFloat(getComputedStyle(part).scrollMarginBlockEnd) - frame.bottom;
  const head = box.top - frame.top;
  const by = under > 0 ? Math.min(under, head) : Math.min(head, 0);
  if (by !== 0) settings.scrollBy({ top: by, behavior: 'instant' });
}

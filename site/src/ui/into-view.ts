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
 */
export function bringIntoView(part: HTMLElement): void {
  const action = part.closest('.workspace')?.querySelector<HTMLElement>('.side-actions') ?? null;
  const rides = action !== null && getComputedStyle(action).position === 'sticky';
  part.style.scrollMarginBlockEnd = rides ? `${action.offsetHeight}px` : '';
  part.scrollIntoView({ block: 'nearest' });
}

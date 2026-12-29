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
 * once the part is gone, or when another part is brought into view. Only the settings are scrolled, never the
 * page. Returns the way to end it, or nothing where the part stands in nothing that scrolls like that.
 *
 * A browser moves the settings by itself only as what they measure changes: given more or less room, or more
 * or less to hold, it cuts their place short, or puts back one they had before it did. So a move that comes
 * with such a change is the browser's, and a move with none is the visitor's, by however little and by
 * whatever means: a wheel, a finger, the scrollbar, the keys.
 */
function keepInView(part: HTMLElement): (() => void) | undefined {
  const settings = part.closest<HTMLElement>('.side-scroll, .side-actions');
  if (settings === null) return undefined;
  const measures = (): string => `${settings.clientHeight} ${settings.scrollHeight}`;
  let room = settings.clientHeight;
  /** What they measured, and where they stood, when they were last looked at. */
  let measured = measures();
  let left = settings.scrollTop;
  const look = (): void => {
    measured = measures();
    left = settings.scrollTop;
  };

  const resized = new ResizeObserver(() => {
    // The part has gone, with a new job or a changed setting, which its size says as it goes.
    if (!part.isConnected) return end();
    if (settings.clientHeight !== room) {
      room = settings.clientHeight;
      showIn(settings, part);
    }
    look();
  });
  const scrolled = (): void => {
    if (measures() !== measured) look();
    // Less than half a pixel is rounding. It is not forgotten: several such steps add up.
    else if (Math.abs(settings.scrollTop - left) >= 0.5) end();
  };
  const end = (): void => {
    resized.disconnect();
    settings.removeEventListener('scroll', scrolled);
  };
  resized.observe(settings);
  resized.observe(part);
  // What they hold is watched too, so that what they measure is known by the time they are scrolled.
  for (const held of settings.children) resized.observe(held);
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

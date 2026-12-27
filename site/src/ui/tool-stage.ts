/** Lets everything the change set off (a re-render, the effects that follow it) reach the DOM. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

/** Stops following the workspace, when one is being followed. */
let unfollow: (() => void) | undefined;

/**
 * Keeps --workspace-top on the hero equal to the distance from the top of the window to the top of
 * the workspace, as the page scrolls, the window changes size or the tool redraws itself. The side
 * panel takes its height from it: without it the panel is as tall as when it is pinned to the top,
 * and at the top of the page, where it rests under the heading, its last control would lie below
 * the window's edge.
 */
function followWorkspace(hero: HTMLElement): () => void {
  let frame = 0;
  let written = '';
  const measure = (): void => {
    frame = 0;
    const top = hero.querySelector('.workspace')?.getBoundingClientRect().top;
    const value = top === undefined ? '' : `${Math.max(0, Math.round(top))}px`;
    if (value === written) return;
    written = value;
    if (value === '') hero.style.removeProperty('--workspace-top');
    else hero.style.setProperty('--workspace-top', value);
  };
  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(measure);
  };
  // A tool that shows its workspace a moment after it starts working changes the hero's height then.
  const redrawn = new ResizeObserver(schedule);
  redrawn.observe(hero);
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  addEventListener('keydown', noteKey, true);
  addEventListener('pointerdown', notePointer, true);
  hero.addEventListener('focusin', keepClearOfAction);
  measure();
  return () => {
    redrawn.disconnect();
    removeEventListener('scroll', schedule);
    removeEventListener('resize', schedule);
    removeEventListener('keydown', noteKey, true);
    removeEventListener('pointerdown', notePointer, true);
    hero.removeEventListener('focusin', keepClearOfAction);
    cancelAnimationFrame(frame);
    hero.style.removeProperty('--workspace-top');
  };
}

/** What is left between a control that has the focus and the action that rides under it, in pixels: the ring and a little air. */
const CLEAR_OF_ACTION = 12;

/** Whether the visitor works with the keys: what they did last was press one, and not the mouse or the screen. */
let withKeys = false;
const noteKey = (): void => {
  withKeys = true;
};
const notePointer = (): void => {
  withKeys = false;
};

/**
 * In a narrow window the action rides at the foot, over whatever is scrolled under it. The browser knows
 * nothing of that when it brings a control into view that was reached with the Tab key, and stops with it
 * under the action, where nobody sees that it has the focus. This scrolls on by as much as is hidden, and
 * by no more than leaves the top of the control in view. Under a mouse nothing may move: the button that
 * was pressed would be gone from under it before it is let go, and the press would count for nothing.
 *
 * Safari brings the control into view a moment after it has the focus, so it is looked at once more then.
 */
function keepClearOfAction({ target }: FocusEvent): void {
  if (!withKeys || !(target instanceof Element)) return;
  scrollClearOfAction(target);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (withKeys && target === document.activeElement) scrollClearOfAction(target);
    }),
  );
}

function scrollClearOfAction(target: Element): void {
  const action = target.closest('.workspace')?.querySelector('.side-actions') ?? null;
  if (action === null || action.contains(target) || getComputedStyle(action).position !== 'sticky') return;
  const [control, bar] = [target.getBoundingClientRect(), action.getBoundingClientRect()];
  const hidden = control.bottom + CLEAR_OF_ACTION - bar.top;
  if (control.top >= bar.bottom || hidden <= 0) return;
  scrollBy({ top: Math.min(hidden, control.top - CLEAR_OF_ACTION), behavior: 'instant' });
}

/**
 * Moves a tool page between its opening state, where the heading leads and the drop panel waits,
 * and its working state, where the heading steps back and the tool takes the page. `apply` is
 * where the tool swaps its own content: set the state that replaces the drop panel with the
 * workspace, or the other way round on "Start over".
 *
 * The two changes are made together as one view transition where the browser has them, and at once
 * where it does not, or when the page is in that state already. A transition comes a frame later at
 * the soonest, and until then the visitor can still press Cancel or drop another file: `wanted` is
 * asked when it comes, and when it says no nothing changes. Resolves when the DOM has changed, which
 * is before the animation ends.
 */
export async function setToolStage(
  state: 'empty' | 'working',
  apply: () => void,
  wanted: () => boolean = () => true,
): Promise<void> {
  const hero = document.querySelector<HTMLElement>('[data-tool-hero]');
  // A page starts in its opening state without saying so.
  const staged = hero?.getAttribute('data-state') ?? 'empty';

  const change = async (): Promise<void> => {
    if (!wanted()) return;
    hero?.setAttribute('data-state', state);
    apply();
    await settled();
    unfollow?.();
    unfollow = undefined;
    if (state === 'working' && hero !== null) {
      // The tool takes the window: it starts at the top, where its side panel has the most room.
      hero.querySelector('.tool-stage')?.scrollIntoView({ block: 'start' });
      unfollow = followWorkspace(hero);
    }
  };

  if (staged === state || !('startViewTransition' in document)) return change();

  const transition = document.startViewTransition(change);
  // A transition is skipped when the tab is hidden or another one starts. The change is made all
  // the same, so there is nothing to report.
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
  return transition.updateCallbackDone;
}

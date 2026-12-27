/**
 * Looks after the visitor who is quicker than the page. A tool's panel is there as soon as the page is, and
 * the tool that answers it comes later: over a slow connection by many seconds.
 *
 * A button that is pressed in that time shows that it is at work, and is pressed for the visitor when the
 * tool has come, however late that is. Whatever the visitor presses or types meanwhile takes that back: they
 * have moved on, and nothing may open over what they do now. A browser opens its file dialog only for a few
 * seconds after a press, so a button that asks for one and was pressed too long ago cannot be pressed for
 * them: it gets the focus, and words over the panel say to press it again. A file that is dropped is turned
 * down, since the browser would open it in place of the page.
 *
 * A tool that does not come has a notice put in its place, and nothing of it turns or waits any more: at once
 * where the browser says that it failed, which it has tried twice by then, and after `patience` milliseconds
 * where nothing is heard of it. One that comes after that takes its place back.
 *
 * ToolPage.astro keeps the words for all this. `earlyPressScript` puts the function into the page as text, so
 * it can use nothing from outside itself.
 */
function mindEarlyVisitor(pressLasts: number, patience: number): void {
  let pressed: { button: HTMLElement; at: number } | undefined;
  /** The parts of the page that failed or are overdue. Nobody is told to wait for those. */
  const missing = new Set<Element>();
  let overdue = false;

  const forget = (): void => {
    pressed?.button.removeAttribute('aria-busy');
    pressed = undefined;
  };

  const fill = (place: Element | null | undefined, words: string): DocumentFragment | undefined => {
    const kept = document.querySelector<HTMLTemplateElement>(`template[data-tool-${words}]`);
    if (!place || !kept) return undefined;
    place.replaceChildren(kept.content.cloneNode(true));
    return kept.content;
  };

  const giveUpOn = (island: Element, words: string): void => {
    missing.add(island);
    if (pressed && island.contains(pressed.button)) pressed.button.removeAttribute('aria-busy');
    const stage = island.closest('.tool-stage');
    if (!stage || !fill(stage.querySelector('[data-tool-words]'), words)) return;
    const hadFocus = island.contains(document.activeElement);
    stage.setAttribute('data-missing', '');
    if (hadFocus) stage.querySelector<HTMLElement>('[data-tool-words]')?.focus();
  };

  // Before anything on the page hears of the key or the press, since either may open something of its own.
  addEventListener('keydown', forget, true);
  addEventListener(
    'click',
    ({ target }) => {
      forget();
      const button = target instanceof Element ? target.closest('button') : null;
      document.querySelector('.tool-stage:not([data-missing]) > [data-tool-words]')?.replaceChildren();
      const island = button?.closest('astro-island[ssr]');
      if (!button || !island) return;
      pressed = { button, at: performance.now() };
      if (!overdue && !missing.has(island)) button.setAttribute('aria-busy', 'true');
    },
    true,
  );

  // Astro sends this one to the island alone. On its way down everybody hears it.
  document.addEventListener(
    'astro:hydrate',
    ({ target }) => {
      const island = target as Element;
      missing.delete(island);
      const stage = island.closest('.tool-stage[data-missing]');
      stage?.removeAttribute('data-missing');
      stage?.querySelector('[data-tool-words]')?.replaceChildren();
      if (!pressed || !island.contains(pressed.button)) return;
      const { button, at } = pressed;
      forget();
      const lasts = 'userActivation' in navigator ? navigator.userActivation.isActive : performance.now() - at < pressLasts;
      if (lasts || !button.hasAttribute('data-opens-files')) {
        button.click();
        return;
      }
      const words = island.closest('.tool-stage')?.querySelector('[data-tool-words]');
      if (!fill(words, 'ready')) return;
      const name = words?.querySelector('[data-pressed]');
      if (name) name.textContent = button.textContent;
      // It may have the focus from the first press, without a ring and out of view: it has to lose it to be given it anew.
      button.blur();
      button.focus({ focusVisible: true } as FocusOptions);
    },
    true,
  );

  document.addEventListener('astro:hydration-error', ({ target }) => giveUpOn(target as Element, 'failed'), true);

  setTimeout(function look() {
    // The page itself may still be on its way.
    if (document.readyState === 'loading') {
      setTimeout(look, 1000);
      return;
    }
    overdue = true;
    for (const island of document.querySelectorAll('astro-island[ssr]')) if (!missing.has(island)) giveUpOn(island, 'overdue');
  }, patience);

  const refuse = (event: DragEvent): void => {
    if (document.querySelector('.tool-stage astro-island[ssr]') === null || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  };
  addEventListener('dragover', refuse);
  addEventListener('drop', refuse);
}

/** For a browser that does not say whether a press still counts: the five seconds it does, less a little to be sure. */
const PRESS_LASTS = 4500;

/** Half a minute: three times what a tool takes over a slow phone connection. */
export const TOOL_PATIENCE = 30_000;

/**
 * The script for the head of every page. It is written into the page because it has to be there before any
 * other script is, and those are what the visitor waits for. BaseHead.astro says how the policy lets it run.
 */
export function earlyPressScript(): string {
  return `(${mindEarlyVisitor.toString()})(${PRESS_LASTS},${TOOL_PATIENCE})`;
}

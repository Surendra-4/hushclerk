import { BUTTON_NOT_ARRIVED } from '../ui/problem';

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
 * where nothing is heard of it. One that comes after that takes its place back. A button outside a tool, such as
 * the one for the licence key, stays where it is, and `elsewhere` is said beside it once it is pressed.
 *
 * ToolPage.astro keeps the other words. `earlyPressScript` puts the function into the page as text, so
 * it can use nothing from outside itself.
 */
function mindEarlyVisitor(pressLasts: number, patience: number, elsewhere: string): void {
  let pressed: { button: HTMLElement; at: number } | undefined;
  /** The parts of the page that failed or are overdue. Nobody is told to wait for those. */
  const missing = new Set<Element>();
  let overdue = false;

  const forget = (): void => {
    pressed?.button.removeAttribute('aria-busy');
    pressed = undefined;
  };

  /** Puts what the page keeps under a name into its place over the tool. */
  const fill = (place: Element | null | undefined, words: string): boolean => {
    const kept = document.querySelector<HTMLTemplateElement>(`template[data-tool-${words}]`);
    if (!place || !kept) return false;
    place.replaceChildren(kept.content.cloneNode(true));
    return true;
  };

  const takeBack = (): void => {
    for (const sentence of document.querySelectorAll('.not-arrived')) sentence.remove();
  };
  /** Once: a part that fails after it was overdue has had it said already. */
  const sayBeside = (island: Element): void => {
    if (island.nextElementSibling?.matches('.not-arrived')) return;
    takeBack();
    const sentence = document.createElement('p');
    sentence.className = 'not-arrived';
    sentence.setAttribute('role', 'alert');
    sentence.textContent = elsewhere;
    island.after(sentence);
  };

  const giveUpOn = (island: Element, words: string): void => {
    missing.add(island);
    const awaited = pressed !== undefined && island.contains(pressed.button);
    if (awaited) pressed?.button.removeAttribute('aria-busy');
    const stage = island.closest('.tool-stage');
    if (!stage && awaited) sayBeside(island);
    const place = stage?.querySelector<HTMLElement>('[data-tool-gone]');
    if (!stage || !fill(place, words)) return;
    const hadFocus = island.contains(document.activeElement);
    stage.setAttribute('data-missing', '');
    if (hadFocus) place?.focus();
  };

  // Before anything on the page hears of the key or the press, since either may open something of its own.
  addEventListener(
    'keydown',
    ({ key }) => {
      // By itself it does nothing here. It may be on its way to another window, with the visitor still waiting.
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(key)) return;
      forget();
      if (key === 'Escape') takeBack();
    },
    true,
  );
  // The buttons of a mouse and a pen do more than click. A finger may only be scrolling, and is heard of once it has pressed.
  addEventListener(
    'pointerdown',
    ({ pointerType }) => {
      if (pointerType !== 'touch') forget();
    },
    true,
  );
  addEventListener(
    'click',
    ({ target }) => {
      forget();
      takeBack();
      const button = target instanceof Element ? target.closest('button') : null;
      document.querySelector('[data-tool-back]')?.replaceChildren();
      const island = button?.closest('astro-island[ssr]');
      if (!button || !island) return;
      pressed = { button, at: performance.now() };
      if (!overdue && !missing.has(island)) button.setAttribute('aria-busy', 'true');
      else if (!island.closest('.tool-stage')) sayBeside(island);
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
      stage?.querySelector('[data-tool-gone]')?.replaceChildren();
      if (!pressed || !island.contains(pressed.button)) return;
      takeBack();
      const { button, at } = pressed;
      forget();
      // Both: a browser that says a press counts may mean a later one, such as a turn of the wheel in some of them.
      const lasts = performance.now() - at < pressLasts && (!('userActivation' in navigator) || navigator.userActivation.isActive);
      if (lasts || !button.hasAttribute('data-opens-files')) {
        button.click();
        return;
      }
      const place = island.closest('.tool-stage')?.querySelector('[data-tool-back]');
      if (!fill(place, 'ready')) return;
      const name = place?.querySelector('[data-pressed]');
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

/** A browser opens a file dialog for five seconds after a press: that, less a little to be sure. */
const PRESS_LASTS = 4500;

/** Half a minute: three times what a tool takes over a slow phone connection. */
export const TOOL_PATIENCE = 30_000;

/**
 * The script for the head of every page. It is written into the page because it has to be there before any
 * other script is, and those are what the visitor waits for. BaseHead.astro says how the policy lets it run.
 */
export function earlyPressScript(): string {
  return `(${mindEarlyVisitor.toString()})(${PRESS_LASTS},${TOOL_PATIENCE},${JSON.stringify(BUTTON_NOT_ARRIVED)})`;
}

/**
 * Looks after the visitor who is quicker than the page. A tool's panel is there as soon as the page is, and
 * the tool that answers it comes later: over a slow connection by many seconds.
 *
 * A button that is pressed in that time shows that it is at work, and is pressed for the visitor when the
 * tool has come. After `pressLasts` milliseconds it is only let go: a browser opens a file dialog for five
 * seconds after a press, and what it would not open then is not worth trying. A file that is dropped is
 * turned down, since the browser would open it in place of the page. And a tool that does not come at all,
 * which has been tried twice by then, has the notice put in its place that ToolPage.astro keeps for that.
 *
 * `earlyPressScript` puts this function into the page as text, so it can use nothing from outside itself.
 */
function mindEarlyVisitor(pressLasts: number): void {
  let pressed: { button: Element; at: number } | undefined;

  document.addEventListener('click', ({ target }) => {
    const button = target instanceof Element ? target.closest('button') : null;
    const island = button?.closest('astro-island[ssr]');
    if (!button || !island) return;
    pressed?.button.removeAttribute('aria-busy');
    pressed = { button, at: performance.now() };
    button.setAttribute('aria-busy', 'true');
    island.addEventListener(
      'astro:hydrate',
      () => {
        if (pressed?.button !== button) return;
        const { at } = pressed;
        pressed = undefined;
        button.removeAttribute('aria-busy');
        if (performance.now() - at < pressLasts) button.click();
      },
      { once: true },
    );
  });

  const refuse = (event: DragEvent): void => {
    if (document.querySelector('.tool-stage astro-island[ssr]') === null || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  };
  addEventListener('dragover', refuse);
  addEventListener('drop', refuse);

  document.addEventListener('astro:hydration-error', ({ target }) => {
    pressed?.button.removeAttribute('aria-busy');
    pressed = undefined;
    const stage = target instanceof Element ? target.closest('.tool-stage') : null;
    const notice = document.querySelector<HTMLTemplateElement>('template[data-tool-missing]');
    if (stage !== null && notice !== null) stage.prepend(notice.content.cloneNode(true));
  });
}

/** Four and a half seconds: the browser's five, less a little to be sure. */
const PRESS_LASTS = 4500;

/**
 * The script for the head of every page. It is written into the page because it has to be there before any
 * other script is, and those are what the visitor waits for. BaseHead.astro says how the policy lets it run.
 */
export function earlyPressScript(): string {
  return `(${mindEarlyVisitor.toString()})(${PRESS_LASTS})`;
}

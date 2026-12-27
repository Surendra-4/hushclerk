import { useEffect, useReducer, useState } from 'preact/hooks';
import { asksNotToBeCounted, keepChoice, keptChoice, NOT_COUNTED_CHANGED } from '../../config/not-counted';
import type { CountingChoiceWords } from '../../content/types';
import { Switch } from '../../ui/check';

/**
 * The switch under "How page views are counted": on, this browser is left out of the count. Where a setting
 * of the browser has done that already it stands on and cannot be changed, and says so.
 */
export function CountingSwitch({ words }: { words: CountingChoiceWords }) {
  // The browser is asked anew each time this is drawn, so all there is to note is that something may have changed.
  const [, look] = useReducer((count: number, _event: Event) => count + 1, 0);
  const [mounted, setMounted] = useState(false);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    setMounted(true);
    // Another tab has changed it, the list below has removed it, or the visitor has come back to this page.
    const news = ['storage', NOT_COUNTED_CHANGED, 'pageshow'];
    for (const type of news) addEventListener(type, look);
    return () => {
      for (const type of news) removeEventListener(type, look);
    };
  }, []);

  // As the server draws it, before the browser can be asked, it is off and waits.
  const asks = mounted && asksNotToBeCounted(navigator);
  const chosen = mounted ? keptChoice() : undefined;
  const hint = asks ? words.browserAsks : mounted && (chosen === undefined || refused) ? words.notKept : words.reach;

  return (
    <div class="counting-choice">
      <Switch
        checked={asks || chosen === true}
        disabled={asks || chosen === undefined}
        hint={hint}
        onChange={(event) => {
          setRefused(!keepChoice(event.currentTarget.checked));
          // The list of what the browser keeps is on this page too.
          dispatchEvent(new Event(NOT_COUNTED_CHANGED));
        }}
      >
        {words.label}
      </Switch>
    </div>
  );
}

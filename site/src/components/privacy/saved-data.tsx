import type { Ref } from 'preact';
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { COUNTRY_KEPT } from '../../config/currency';
import { kept } from '../../content/kept';
import type { Kept } from '../../content/kept';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { firstControl } from '../../ui/first-control';
import { focusWithRing } from '../../ui/focus-with-ring';
import { removeLicenceKey, useStoredLicence } from '../../ui/licence-store';
import { Notice } from '../../ui/notice';

/** "your licence key", at the start of a line. */
const asHeading = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

const inWords = (things: readonly Kept[]): string =>
  new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(things.map(({ name }) => name));

/** What of the list this browser holds right now. One that keeps no site data holds nothing. */
function savedNow(): readonly Kept[] {
  try {
    return kept.filter(({ key }) => localStorage.getItem(key) !== null);
  } catch {
    return [];
  }
}

/** Takes away everything the site has saved in this browser. */
function removeAll(): void {
  // Through its store, which tells the button in the header that the key is gone.
  removeLicenceKey();
  try {
    localStorage.clear();
  } catch {
    // The browser keeps no site data, so there is none to remove.
  }
}

export interface SavedDataViewProps {
  /** What is saved. Undefined in the page as the server draws it, before the browser can be asked. */
  saved: readonly Kept[] | undefined;
  /** Whether a key is saved whose plan is still running. */
  planRunning: boolean;
  /** Whether the button has been pressed, and the visitor is asked once more. */
  asking: boolean;
  /** What the visitor has removed on this page. */
  removed: readonly Kept[];
  onAsk: () => void;
  onKeep: () => void;
  onRemove: () => void;
  /** The part under the list, which takes the focus when what was pressed in it is gone. */
  foot?: Ref<HTMLDivElement>;
}

/** The list and what can be done about it, as a picture of their state. SavedData supplies the state. */
export function SavedDataView(props: SavedDataViewProps) {
  const { saved, foot } = props;
  return (
    <div class="panel">
      <ul class="saved-list">
        {kept.map((thing) => (
          <li key={thing.key}>
            <h3>{asHeading(thing.name)}</h3>
            {saved !== undefined &&
              (saved.includes(thing) ? <Badge tone="accent">Saved</Badge> : <Badge>Not saved</Badge>)}
            <p>{thing.why}</p>
          </li>
        ))}
      </ul>
      <div class="saved-foot">
        <div ref={foot} role="group" aria-label="What is saved in this browser" tabIndex={-1}>
          <Foot {...props} />
        </div>
      </div>
    </div>
  );
}

function Foot({ saved, planRunning, asking, removed, onAsk, onKeep, onRemove }: SavedDataViewProps) {
  if (saved?.length === 0) {
    if (removed.length === 0) return <p>Nothing is saved in this browser now.</p>;
    return (
      <Notice tone="success" title="Nothing is saved in this browser now">
        <p>Removed: {inWords(removed)}.</p>
        {removed.some(({ key }) => key === 'odt.country') && (
          <p>The next page you open asks for the country again and keeps the answer.</p>
        )}
      </Notice>
    );
  }
  if (saved === undefined || !asking) {
    return (
      <Button icon="trash" disabled={saved === undefined} onClick={onAsk}>
        Remove all of it
      </Button>
    );
  }
  return (
    <Notice tone="warning" title="Remove all of it from this browser?">
      <p>This removes {inWords(saved)}.</p>
      {planRunning && (
        <p>
          The paid part of the tools ends in this browser until you enter the licence key again. Keep the message it came
          in.
        </p>
      )}
      {saved.some(({ key }) => key === 'odt.replace.settings') && (
        <p>If Batch Replace is open in another tab, close that tab first: it still has your list, and can save it again.</p>
      )}
      <div class="notice-actions">
        <Button size="sm" variant="danger" icon="trash" onClick={onRemove}>
          Remove
        </Button>
        <Button size="sm" onClick={onKeep}>
          Keep
        </Button>
      </div>
    </Notice>
  );
}

/** What the site keeps in this browser, which of it is there right now, and the way to remove it all. */
export function SavedData() {
  // The browser is asked anew each time this is drawn, so all there is to note is that something may have changed.
  const [, look] = useReducer((count: number, _event: Event) => count + 1, 0);
  const [mounted, setMounted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [removed, setRemoved] = useState<readonly Kept[]>([]);
  // This draws it again when a key is entered or removed on this page, in the header's dialog.
  const { license, expired } = useStoredLicence();
  const foot = useRef<HTMLDivElement>(null);
  const pressed = useRef<'ask' | 'keep' | 'remove' | undefined>(undefined);

  useEffect(() => {
    setMounted(true);
    // The first tells of other tabs, the second of this page, which has asked for the country by itself.
    addEventListener('storage', look);
    addEventListener(COUNTRY_KEPT, look);
    return () => {
      removeEventListener('storage', look);
      removeEventListener(COUNTRY_KEPT, look);
    };
  }, []);

  // The button that was pressed is gone by now. The focus goes on to the question or the outcome that
  // took its place, or back to the button that asked.
  useLayoutEffect(() => {
    if (pressed.current === undefined) return;
    focusWithRing(pressed.current === 'keep' ? firstControl(foot.current) : foot.current);
    pressed.current = undefined;
  });

  const saved = mounted ? savedNow() : undefined;
  return (
    <SavedDataView
      saved={saved}
      planRunning={license !== null && !expired}
      asking={asking}
      removed={removed}
      foot={foot}
      onAsk={() => {
        pressed.current = 'ask';
        setAsking(true);
      }}
      onKeep={() => {
        pressed.current = 'keep';
        setAsking(false);
      }}
      onRemove={() => {
        pressed.current = 'remove';
        // Asked again: another tab may have changed it since the question was put.
        setRemoved(savedNow());
        setAsking(false);
        removeAll();
      }}
    />
  );
}

import type { Ref } from 'preact';
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { COUNTRY_KEPT } from '../../config/currency';
import { NOT_COUNTED_CHANGED, NOT_COUNTED_KEY } from '../../config/not-counted';
import { countsPageViews } from '../../config/page-views';
import { kept } from '../../content/kept';
import type { Kept } from '../../content/kept';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { firstControl } from '../../ui/first-control';
import { focusWithRing } from '../../ui/focus-with-ring';
import { bringIntoView } from '../../ui/into-view';
import { removeLicenceKey, useStoredLicence } from '../../ui/licence-store';
import { LiveArea } from '../../ui/live-area';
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

/** Takes everything on the list out of this browser. */
function removeAll(): void {
  try {
    for (const { key } of kept) localStorage.removeItem(key);
  } catch {
    // The browser keeps no site data, so there is none to remove.
  }
  // The licence key has a store of its own, which tells the button in the header that the key is gone.
  removeLicenceKey();
  // And the switch over the list, where there is one, goes off.
  dispatchEvent(new Event(NOT_COUNTED_CHANGED));
}

/** The words over the question and the outcome, which also name the part of the page they stand in. */
const QUESTION = 'Remove all of it from this browser?';
const OUTCOME = 'Nothing is saved in this browser now';

const NOTHING: readonly Kept[] = [];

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
  /** Whether the site counts its page views, and so has a choice not to be counted to keep. */
  counting?: boolean;
}

/** The list and what can be done about it, as a picture of their state. SavedData supplies the state. */
export function SavedDataView(props: SavedDataViewProps) {
  const { saved, asking, removed, foot, counting = countsPageViews } = props;
  // A site that does not count lists that choice only while a browser still has it, or has just given it up.
  const listed = kept.filter(
    (thing) => counting || thing.key !== NOT_COUNTED_KEY || saved?.includes(thing) || removed.includes(thing),
  );
  const name = saved?.length === 0 ? OUTCOME : saved !== undefined && asking ? QUESTION : undefined;
  return (
    <div class="panel">
      <ul class="saved-list">
        {listed.map((thing) => (
          <li key={thing.key}>
            <h3>{asHeading(thing.name)}</h3>
            {saved !== undefined &&
              (saved.includes(thing) ? <Badge tone="accent">Saved</Badge> : <Badge>Not saved</Badge>)}
            <p>{thing.why}</p>
          </li>
        ))}
      </ul>
      <div class="saved-foot">
        <div ref={foot} role={name && 'group'} aria-label={name} tabIndex={-1}>
          <Foot {...props} />
        </div>
      </div>
    </div>
  );
}

/** The question, or what has been removed: null while there is neither. */
function Said({ saved, planRunning, asking, removed, onKeep, onRemove }: SavedDataViewProps) {
  if (saved?.length === 0) {
    if (removed.length === 0) return null;
    return (
      <Notice tone="success" title={OUTCOME}>
        <p>Removed: {inWords(removed)}.</p>
        {removed.some(({ key }) => key === 'odt.country') && (
          <p>The next page you open asks for the country again and keeps the answer.</p>
        )}
      </Notice>
    );
  }
  if (saved === undefined || !asking) return null;
  return (
    <Notice tone="warning" title={QUESTION}>
      <p>This removes {inWords(saved)}.</p>
      {planRunning && (
        <p>
          The paid part of the tools is closed in this browser until you enter the licence key again. You will need the
          message it came in.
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

function Foot(props: SavedDataViewProps) {
  const { saved, asking, removed, onAsk } = props;
  return (
    <>
      {/* Here before there is anything in it, so that what comes is read out. */}
      <LiveArea>
        <Said {...props} />
      </LiveArea>
      {saved?.length === 0 && removed.length === 0 && <p>{OUTCOME}.</p>}
      {saved?.length !== 0 && !(saved !== undefined && asking) && (
        <Button icon="trash" disabled={saved === undefined} onClick={onAsk}>
          Remove all of it
        </Button>
      )}
    </>
  );
}

/** What the site keeps in this browser, which of it is there right now, and the way to remove it all. */
export function SavedData() {
  // The browser is asked anew each time this is drawn, so all there is to note is that something may have changed.
  const [, look] = useReducer((count: number, _event: Event) => count + 1, 0);
  const [mounted, setMounted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [removed, setRemoved] = useState(NOTHING);
  // This draws it again when a key is entered or removed on this page, in the header's dialog.
  const { license, expired } = useStoredLicence();
  const foot = useRef<HTMLDivElement>(null);
  const pressed = useRef<'ask' | 'keep' | 'remove' | undefined>(undefined);

  useEffect(() => {
    setMounted(true);
    // Another tab has changed something, this page has asked for the country by itself or been told not to
    // count, or the visitor has come back to it from another page.
    const news = ['storage', COUNTRY_KEPT, NOT_COUNTED_CHANGED, 'pageshow'];
    for (const type of news) addEventListener(type, look);
    return () => {
      for (const type of news) removeEventListener(type, look);
    };
  }, []);

  // The button that was pressed is gone by now. The focus goes on to the question or the outcome that
  // took its place, or back to the button that asked.
  useLayoutEffect(() => {
    if (pressed.current === undefined || foot.current === null) return;
    focusWithRing(pressed.current === 'keep' ? firstControl(foot.current) : foot.current);
    bringIntoView(foot.current);
    pressed.current = undefined;
  });

  const saved = mounted ? savedNow() : undefined;
  // The question and the outcome are about what was there when they were put. Once nothing is left there is
  // nothing to ask, and once something is saved again the outcome is out of date.
  useEffect(() => {
    if (saved === undefined) return;
    if (saved.length === 0) setAsking(false);
    else setRemoved(NOTHING);
  });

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

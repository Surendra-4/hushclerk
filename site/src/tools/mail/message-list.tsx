import type { MailSummary } from '@odt/mail/model';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button, DataGrid, EmptyState, focusNext, Icon, TextInput } from '../../ui';
import type { GridColumn } from '../../ui';
import type { MailStore } from './store';
import { listDate, listStatus, senderText } from './words';

/** How long after the last key press a filter is applied, in milliseconds. */
const FILTER_DELAY = 250;

/** Stands in for a row whose stretch of the folder could not be fetched, so that it does not wait for ever. */
const UNFETCHED: MailSummary = { id: '', folderId: '', subject: '', from: null, to: [], date: null, attachmentCount: 0 };

interface ListToolsProps {
  store: MailStore;
  /** How many messages the folder on screen holds. */
  folderCount: number;
}

/**
 * The filter over the list, what it found and how many messages are ticked, and the ticking of
 * every message at once. None of it changes height, so the list under it never moves.
 */
function ListTools({ store, folderCount }: ListToolsProps) {
  const applied = store.query.value;
  const [typed, setTyped] = useState(applied);
  const search = store.search.value;
  const selecting = store.selecting.value;
  // Read so that the count is drawn again when a message is ticked.
  const ticked = store.ticksChanged.value >= 0 ? store.tickedCount() : 0;
  const rowCount = store.rowCount();

  // The store empties the filter when another folder is chosen or a search is given up, and the field follows.
  // It follows only that: not the store's words as the list is first drawn, nor its own words coming back, since
  // more may have been typed by then. Before the paint, so that nothing is typed into words that are about to go.
  const handed = useRef(applied);
  useLayoutEffect(() => {
    if (applied === handed.current) return;
    handed.current = applied;
    setTyped(applied);
  }, [applied]);

  useEffect(() => {
    if (typed === applied) return;
    const timer = setTimeout(() => {
      handed.current = typed;
      void store.find(typed);
    }, FILTER_DELAY);
    return () => clearTimeout(timer);
  }, [typed, applied, store]);

  const status = listStatus(folderCount, search, selecting, ticked);
  const counting = search.kind === 'reading' || selecting !== null;

  // A button that starts or stops the reading gives way to another as it is pressed.
  const toolbar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    focusNext(() => toolbar.current?.querySelector<HTMLElement>('button:not(:disabled)'));
  }, [counting]);

  return (
    <div class="mail-list-tools">
      <TextInput
        type="search"
        size="sm"
        placeholder="Filter by sender or subject"
        aria-label="Filter messages by sender or subject"
        value={typed}
        onInput={(event) => setTyped(event.currentTarget.value)}
      />
      {/* While a folder is read the count goes up all the time. Only what it comes to is read out. */}
      <p class="mail-list-status" role="status" aria-live={counting ? 'off' : 'polite'} title={status}>
        {status}
      </p>
      <div ref={toolbar} class="toolbar">
        {search.kind === 'reading' && (
          <Button size="sm" onClick={() => store.find('')}>
            Stop searching
          </Button>
        )}
        {selecting !== null && (
          <Button size="sm" onClick={store.stopTicking}>
            Stop
          </Button>
        )}
        {search.kind !== 'reading' && selecting === null && (rowCount > 0 || ticked > 0) && (
          <>
            {/* All that is listed, which the line above counts. It says so in the same words under a filter, and stays,
                switched off, with nothing to tick, so that the button after it never moves. */}
            <Button size="sm" disabled={rowCount === 0} onClick={() => void store.tickAll()}>
              Tick all
            </Button>
            <Button size="sm" onClick={store.untickAll}>
              Untick all
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export interface MessageListProps {
  store: MailStore;
  folderCount: number;
}

/**
 * The messages of the folder on screen: sender and subject, date, and a paperclip for
 * attachments. Rows are fetched as they scroll into view. The arrow keys move through the list,
 * Enter opens a message, Space ticks it; a click moves and opens at once.
 */
export function MessageList({ store, folderCount }: MessageListProps) {
  const arrivals = store.rowsChanged.value;
  const ticks = store.ticksChanged.value;
  const selected = store.selected.value;
  const reading = store.reading.value;
  const search = store.search.value;
  const rowCount = store.rowCount();
  const openId = reading.kind === 'shown' ? reading.message.id : reading.kind === 'none' ? null : reading.summary.id;

  // Made again when rows arrive, which is what draws them.
  const row = useCallback(
    (index: number): MailSummary | undefined => store.row(index) ?? (store.rowFailed(index) ? UNFETCHED : undefined),
    [store, arrivals],
  );

  const columns = useMemo<GridColumn<MailSummary>[]>(
    () => [
      {
        key: 'tick',
        header: 'Ticked',
        headerUnseen: true,
        width: 3,
        cell: (summary) =>
          summary !== UNFETCHED && (
            <input
              type="checkbox"
              class="mail-tick"
              // Reached with Space from the list itself, so that Tab does not stop at every row.
              tabIndex={-1}
              checked={store.isTicked(summary.id)}
              aria-label={`Tick ${summary.subject === '' ? 'this message' : summary.subject}`}
              // On the click itself, not on the change that follows it: the same click selects the
              // row, and a redraw between the two would put the box back as it was.
              onClick={(event) => store.tick(summary.id, event.currentTarget.checked)}
            />
          ),
      },
      {
        key: 'message',
        header: 'Message',
        // Beside a message at its narrowest the list has 17rem.
        width: { min: 7 },
        cell: (summary) =>
          summary === UNFETCHED ? (
            <span class="mail-row">
              <span class="mail-row-subject" data-empty="">
                This part of the folder could not be read.
              </span>
            </span>
          ) : (
            <span class="mail-row" data-open={summary.id === openId ? '' : undefined}>
              <span class="mail-row-from" data-empty={summary.from === null ? '' : undefined}>
                {senderText(summary.from) || '(no sender)'}
              </span>
              <span class="mail-row-subject" data-empty={summary.subject === '' ? '' : undefined}>
                {summary.subject || '(no subject)'}
              </span>
            </span>
          ),
      },
      {
        key: 'date',
        header: 'Date',
        width: 6.75,
        align: 'end',
        cell: (summary) => (
          <span class="mail-row mail-row-when">
            <span>{listDate(summary.date)}</span>
            {summary.attachmentCount > 0 && (
              <span class="mail-row-clip">
                <Icon name="paperclip" size={16} />
                <span class="sr-only">Has attachments</span>
              </span>
            )}
          </span>
        ),
      },
    ],
    // The cells show what is ticked and which message is open, so they are made again when either changes.
    [store, openId, ticks],
  );

  const clickedRow = (event: MouseEvent): number | null => {
    const target = event.target instanceof Element ? event.target : null;
    // A click on a tick box ticks, and opens nothing.
    if (target === null || target.closest('input') !== null) return null;
    const index = target.closest<HTMLElement>('[data-row]')?.dataset.row;
    return index === undefined ? null : Number(index);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const onGrid = event.target instanceof Element && event.target.getAttribute('role') === 'grid';
    if (event.key !== ' ' || selected === null || !onGrid) return;
    const summary = store.row(selected);
    if (summary === undefined) return;
    // Space would otherwise scroll the list by a screenful.
    event.preventDefault();
    store.tick(summary.id, !store.isTicked(summary.id));
  };

  return (
    <div class="mail-list">
      <ListTools store={store} folderCount={folderCount} />
      {rowCount === 0 && search.kind !== 'reading' ? (
        <EmptyState
          icon={search.kind === 'found' ? 'search' : 'mail'}
          title={search.kind === 'found' ? 'Nothing matches' : 'No messages'}
          text={
            search.kind === 'found'
              ? 'No message here has that in its sender or subject.'
              : 'This folder holds no messages of its own.'
          }
        />
      ) : (
        <div
          class="workspace-table mail-list-grid"
          onClick={(event) => {
            const index = clickedRow(event);
            if (index !== null) store.openRow(index);
          }}
          onKeyDown={onKeyDown}
        >
          <DataGrid
            // Another folder or another search is another list: it starts at the top.
            key={`${store.folderId.value ?? ''}\n${search.kind === 'found' ? store.query.value.trim() : ''}`}
            label="Messages"
            keys="In this list the arrow keys move from message to message. Enter opens a message, and Space ticks it for the export."
            columns={columns}
            rowCount={rowCount}
            row={row}
            onRange={store.showRange}
            selected={selected}
            onSelect={store.select}
            onActivate={store.openRow}
          />
        </div>
      )}
    </div>
  );
}

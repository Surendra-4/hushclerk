import type { MailSummary } from '@odt/mail/model';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { Button, counted, DataGrid, EmptyState, formatCount, Icon, TextInput } from '../../ui';
import type { GridColumn } from '../../ui';
import type { MailStore } from './store';
import { listDate, messages, senderText } from './words';

/** How long after the last key press a filter is applied, in milliseconds. */
const FILTER_DELAY = 250;

/** Stands in for a row whose stretch of the folder could not be fetched, so that it does not wait for ever. */
const UNFETCHED: MailSummary = { id: '', folderId: '', subject: '', from: null, to: [], date: null, attachmentCount: 0 };

interface ListToolsProps {
  store: MailStore;
  /** How many messages the folder on screen holds. */
  folderCount: number;
  /** True when the mailbox is one list without folders. */
  flat: boolean;
}

/** The filter over the list, what it found, and the ticking of every message at once. */
function ListTools({ store, folderCount, flat }: ListToolsProps) {
  const applied = store.query.value;
  const [typed, setTyped] = useState(applied);
  const search = store.search.value;
  const selecting = store.selecting.value;
  // Read so that the count of ticked messages is drawn again when it changes.
  const ticked = store.ticksChanged.value >= 0 ? store.tickedCount() : 0;
  const rowCount = store.rowCount();

  // The store empties the filter when another folder is chosen; the field follows.
  useEffect(() => setTyped(applied), [applied]);

  useEffect(() => {
    if (typed === applied) return;
    const timer = setTimeout(() => store.find(typed), FILTER_DELAY);
    return () => clearTimeout(timer);
  }, [typed, applied, store]);

  let status = messages(folderCount);
  if (search.kind === 'reading') status = `Reading ${formatCount(search.done)} of ${messages(search.total)} to search them`;
  else if (search.kind === 'found') status = `${formatCount(search.count)} of ${messages(folderCount)} ${search.count === 1 ? 'matches' : 'match'}`;
  else if (search.kind === 'failed') status = 'This folder could not be searched.';
  else if (selecting !== null) status = `Reading ${formatCount(selecting.done)} of ${messages(selecting.total)} to tick them`;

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
      <p class="mail-list-status" role="status">
        {status}
      </p>
      <div class="toolbar">
        {search.kind === 'reading' && (
          <Button size="sm" variant="ghost" onClick={() => store.find('')}>
            Stop searching
          </Button>
        )}
        {selecting !== null && (
          <Button size="sm" variant="ghost" onClick={store.stopTicking}>
            Stop
          </Button>
        )}
        {search.kind !== 'reading' && selecting === null && rowCount > 0 && (
          <Button size="sm" variant="ghost" onClick={() => void store.tickAll()}>
            {search.kind === 'found' && `Select the ${counted(rowCount, 'match', 'matches')}`}
            {search.kind !== 'found' && (flat ? 'Select all messages' : 'Select all in this folder')}
          </Button>
        )}
        {ticked > 0 && (
          <>
            <span class="toolbar-spacer" />
            <span class="mail-list-ticked">{formatCount(ticked)} ticked</span>
            <Button size="sm" variant="ghost" onClick={store.untickAll}>
              Clear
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
  flat: boolean;
}

/**
 * The messages of the folder on screen: sender and subject, date, and a paperclip for
 * attachments. Rows are fetched as they scroll into view. The arrow keys move through the list,
 * Enter opens a message, Space ticks it; a click moves and opens at once.
 */
export function MessageList({ store, folderCount, flat }: MessageListProps) {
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
        header: '',
        width: 2.75,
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
        header: 'From and subject',
        width: { min: 9 },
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
        width: 6.5,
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
      <ListTools store={store} folderCount={folderCount} flat={flat} />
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
          class="mail-list-grid"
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

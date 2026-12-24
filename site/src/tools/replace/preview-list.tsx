import { Fragment } from 'preact';
import type { TargetedKeyboardEvent } from 'preact';
import { useState } from 'preact/hooks';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { DataGrid } from '../../ui/data-grid';
import type { GridColumn } from '../../ui/data-grid';
import { FileTypeTag } from '../../ui/file-type-tag';
import { counted, formatCount } from '../../ui/format-count';
import { Icon } from '../../ui/icon';
import { FilePath } from './file-path';
import type { FileRow, MatchRow, PreviewRow } from './preview';
import { activity, rows, switchedOff, switchMatches, toggleCollapsed } from './store';
import { leadIn, leadOut, linesOf, matchNotes } from './words';

/** Whether the visitor has switched a match off. */
function isOff({ file, match }: MatchRow): boolean {
  return switchedOff.value.get(file.id)?.has(match.id) ?? false;
}

/** How many of the matches a file's row shows are still switched on. */
function keptIn({ file, shown }: FileRow): number {
  const off = switchedOff.value.get(file.id);
  return off === undefined ? shown.length : shown.filter((match) => !off.has(match.id)).length;
}

/** Switches a match, or every match a file's row shows, to `on`. */
function switchRow(row: PreviewRow, on: boolean): void {
  const matches = row.type === 'match' ? [row.match] : row.shown;
  switchMatches(
    row.file.id,
    matches.map((match) => match.id),
    on,
  );
}

/**
 * The checkbox of a row. It is left out of the tab order: the list is one stop, its rows are
 * walked with the arrow keys, and Space does what a click on the box does.
 */
function UseCell({ row }: { row: PreviewRow }) {
  if (row.type === 'file' && row.shown.length === 0) return null;
  const kept = row.type === 'file' ? keptIn(row) : isOff(row) ? 0 : 1;
  const all = row.type === 'file' ? row.shown.length : 1;
  return (
    <span class="replace-use">
      <input
        type="checkbox"
        tabIndex={-1}
        checked={kept === all}
        indeterminate={kept > 0 && kept < all}
        disabled={activity.value !== null}
        aria-label={
          row.type === 'file'
            ? `Replace all matches in ${row.file.path}`
            : `Replace “${row.match.found}” in ${row.match.where.label}`
        }
        onChange={(event) => switchRow(row, event.currentTarget.checked)}
      />
    </span>
  );
}

function FileState({ row }: { row: FileRow }) {
  switch (row.state) {
    case 'waiting':
      return <>Not checked yet</>;
    case 'skipped':
      return <Badge tone="warning">Skipped</Badge>;
    case 'none':
      return <>No matches</>;
    case 'matches': {
      const off = row.shown.length - keptIn(row);
      return (
        <>
          {off > 0 && <span>{formatCount(off)} off</span>}
          <Badge tone="accent">{counted(row.shown.length, 'match', 'matches')}</Badge>
        </>
      );
    }
  }
}

function FileCell({ row }: { row: FileRow }) {
  const { file, shown, open } = row;
  return (
    <div class="replace-file">
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        icon={open ? 'chevron-down' : 'chevron-right'}
        tabIndex={-1}
        aria-label={`${open ? 'Hide' : 'Show'} the matches in ${file.path}`}
        aria-expanded={open}
        disabled={shown.length === 0}
        onClick={() => toggleCollapsed(file.id)}
      />
      <FileTypeTag fileName={file.file.name} />
      <FilePath path={file.path} />
      <span class="replace-file-state">
        <FileState row={row} />
      </span>
    </div>
  );
}

/**
 * Text with each line break in it drawn as a return mark. A row shows its text on one line, where
 * a break would otherwise pass for a space.
 */
function Marked({ text }: { text: string }) {
  return (
    <>
      {linesOf(text).map((line, index) => (
        <Fragment key={index}>
          {index > 0 && (
            <span class="replace-return">
              <Icon name="return" size={16} />
              <span class="sr-only"> line break </span>
            </span>
          )}
          {line}
        </Fragment>
      ))}
    </>
  );
}

function MatchCell({ row }: { row: MatchRow }) {
  const { match } = row;
  const off = isOff(row);
  // A match that is switched off changes nothing, so there is nothing to say about how it changes.
  const notes = off ? [] : matchNotes(match);
  return (
    <div class="replace-match" data-off={off ? '' : undefined}>
      <span class="replace-where" title={match.where.label}>
        {match.where.label}
      </span>
      <div class="replace-change">
        <p class="replace-text">
          {leadIn(match.before)}
          <del class="gone">
            <Marked text={match.found} />
          </del>
          {!off && match.replacement !== '' && (
            <>
              <span class="sr-only"> becomes </span>
              <ins class="new">
                <Marked text={match.replacement} />
              </ins>
            </>
          )}
          {!off && match.replacement === '' && <span class="sr-only"> is removed </span>}
          {leadOut(match.after)}
        </p>
        {notes.length > 0 && <p class="replace-notes">{notes.join(' ')}</p>}
      </div>
    </div>
  );
}

const columns: readonly GridColumn<PreviewRow>[] = [
  { key: 'use', header: 'Use', width: 3.5, cell: (row) => <UseCell row={row} /> },
  {
    key: 'match',
    header: 'Match',
    width: { min: 18 },
    cell: (row) => (row.type === 'file' ? <FileCell row={row} /> : <MatchCell row={row} />),
  },
];

/** The preview as a list: each file with its matches beneath it. */
export function PreviewList() {
  const list = rows.value;
  const [selected, setSelected] = useState<number | null>(null);
  const row = selected === null ? undefined : list[selected];
  const busy = activity.value !== null;

  // Enter, or a double click: a match is switched, a file is opened or closed.
  const activate = (index: number): void => {
    const target = list[index];
    if (target === undefined) return;
    if (target.type === 'file') {
      if (target.shown.length > 0) toggleCollapsed(target.file.id);
    } else if (!busy) {
      switchRow(target, isOff(target));
    }
  };

  // Space on the selected row is a click on its checkbox.
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLDivElement>): void => {
    // Only when the list itself has the focus: a Space inside a control in a row belongs to that control.
    if (event.key !== ' ' || !(event.target instanceof Element) || event.target.getAttribute('role') !== 'grid') return;
    event.preventDefault();
    if (row === undefined || busy) return;
    if (row.type === 'match') switchRow(row, isOff(row));
    else if (row.shown.length > 0) switchRow(row, keptIn(row) < row.shown.length);
  };

  return (
    <div class="replace-grid replace-preview" style={{ '--rows': String(list.length) }} onKeyDown={onKeyDown}>
      <p class="sr-only">
        In this list the arrow keys move from row to row. Space switches a match, or all the matches of a file, on or
        off. Enter opens or closes a file.
      </p>
      <DataGrid
        label="Matches, file by file"
        columns={columns}
        rows={list}
        selected={selected}
        onSelect={setSelected}
        onActivate={activate}
      />
    </div>
  );
}

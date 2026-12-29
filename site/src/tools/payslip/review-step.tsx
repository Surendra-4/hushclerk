import type { JobFile, PayslipAnalysis } from '@odt/payslip';
import { listPages, placeOf } from '@odt/payslip/plan';
import { useEffect, useRef } from 'preact/hooks';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Chip } from '../../ui/chip';
import { DataGrid } from '../../ui/data-grid';
import type { GridColumn } from '../../ui/data-grid';
import { firstControl } from '../../ui/first-control';
import { focusNext } from '../../ui/focus-next';
import { focusWithRing } from '../../ui/focus-with-ring';
import { counted, formatCount } from '../../ui/format-count';
import { Icon } from '../../ui/icon';
import { SIDE_BY_SIDE } from '../../ui/into-view';
import { LiveArea } from '../../ui/live-area';
import { Notice } from '../../ui/notice';
import { cellText } from './columns';
import { PagePanel } from './page-panel';
import { noIdFound, reviewSentence } from './review';
import type { ReviewRow } from './review';
import { Step } from './step';
import {
  activity,
  analysis,
  analysisStale,
  columns,
  employees,
  fileNameOf,
  flaggedRows,
  leaveOutUndecided,
  narrowed,
  review,
  rows,
  selectedKey,
  mayFocusFound,
  selectRow,
  setOnlyFlagged,
  table,
} from './store';
import { MATCHED_BY } from './words';

/** How many rows of the table are in view before it scrolls. */
const ROWS_IN_VIEW = 9;
const ANCHOR = 'payslip-check';

/** Which pages a row has, out of several files. Only the name of a file gives way where there is no room, and never the page. */
function FromCell({ pages, files }: { pages: readonly number[]; files: readonly JobFile[] }) {
  if (pages.length === 0) return null;
  const all = listPages(pages, files);
  const { name } = files[placeOf(pages[0], files).file];
  const isOneFile = placeOf(pages[pages.length - 1], files).file === placeOf(pages[0], files).file;
  return (
    <span class="payslip-from" title={all}>
      <span class="file-name">{isOneFile ? name : all}</span>
      {isOneFile && <span class="payslip-from-pages">{all.slice(name.length)}</span>}
    </span>
  );
}

/**
 * The columns of the table. The ID has a column of its own only beside a name. Where the pages are out of
 * several files, the column that says which pages a row has says which file they are from.
 */
function gridColumns(files: readonly JobFile[]): GridColumn<ReviewRow>[] {
  const sheet = table.value;
  const { name, id } = columns.value;
  const names = fileNameOf.value;
  const several = files.length > 1;
  // The names of the files the payslips will be are what a person checks here, so those of the files they come from give way: without their ending, which is the same for all.
  const from = files.map(({ name, pageCount }) => ({ name: name.replace(/\.pdf$/i, ''), pageCount }));
  const text = (row: ReviewRow, column: number | undefined): string =>
    sheet === null || row.employee === null ? '' : cellText(sheet, row.employee, column);

  return [
    {
      key: 'employee',
      header: 'Employee',
      width: { min: several ? 10.5 : 10, grow: 2 },
      cell: (row) => {
        if (row.employee !== null) return text(row, name ?? id);
        return row.leftOut ? 'Left out' : <Badge tone="warning">No one yet</Badge>;
      },
    },
    ...(name !== undefined && id !== undefined
      ? [{ key: 'id', header: 'ID', width: 5.5, cell: (row: ReviewRow) => text(row, id) }]
      : []),
    several
      ? { key: 'pages', header: 'From', width: { min: 8, grow: 2 }, cell: (row) => <FromCell pages={row.pages} files={from} /> }
      : { key: 'pages', header: 'Pages', width: 4.5, figures: true, cell: (row) => listPages(row.pages, files) },
    { key: 'matched', header: 'Matched by', width: 6.75, cell: (row) => (row.matched === null ? '' : MATCHED_BY[row.matched]) },
    {
      key: 'file',
      header: 'File name',
      width: { min: several ? 15 : 14.5, grow: 3 },
      cell: (row) => (row.employee === null ? '' : (names.get(row.employee) ?? '')),
    },
    {
      key: 'check',
      header: 'To check',
      width: { min: several ? 7.5 : 9.5, grow: 2 },
      cell: (row) => {
        if (row.notes.length === 0) return '';
        const notes = row.notes.join(' ');
        // The mark is for what the engine was unsure of. What the visitor decided has words alone.
        return (
          <span title={notes}>
            {row.flag !== null && <Icon name="alert" size={16} />} {notes}
          </span>
        );
      },
    },
  ];
}

/** What has to be decided or looked into before the split can be trusted. */
function ToDecide({ waitingPages, idsUnseen }: { waitingPages: number; idsUnseen: boolean }) {
  const leaveAllOut = (): void => {
    leaveOutUndecided();
    // With that decided the action in the side panel is next, or the table where that still waits for something.
    focusNext(
      () =>
        firstControl(document.querySelector('.side-actions')) ??
        document.querySelector<HTMLElement>('.payslip-table [role="grid"]'),
    );
  };

  return (
    <>
      {waitingPages > 0 && (
        <Notice tone="warning" title={`${counted(waitingPages, 'page belongs', 'pages belong')} to no one yet`}>
          <p>
            Nothing is written until {waitingPages === 1 ? 'it is' : 'each of them is'} given to an employee or left
            out. {waitingPages === 1 ? 'Choose its row, read the page' : 'Choose a row, read its page'} under the table,
            and decide.
          </p>
          <div class="notice-actions">
            <Button size="sm" onClick={leaveAllOut}>
              {waitingPages === 1 ? 'Leave it out' : `Leave all ${formatCount(waitingPages)} out`}
            </Button>
          </div>
        </Notice>
      )}
      {idsUnseen && (
        <Notice tone="warning" title="No ID from the list was found on any page">
          <p>Check in step 2 that the right column is chosen as the employee ID, then find the payslips again.</p>
        </Notice>
      )}
    </>
  );
}

/** The table of who gets which pages, and under it the page that is looked at. */
function Split({ files }: { files: readonly JobFile[] }) {
  const shown = rows.value;
  const selected = shown.findIndex((row) => row.key === selectedKey.value);

  return (
    <>
      <div class="payslip-review-tools">
        <Chip
          pressed={narrowed.value}
          count={flaggedRows.value.length}
          disabled={flaggedRows.value.length === 0}
          onClick={() => setOnlyFlagged(!narrowed.value)}
        >
          Needs a look
        </Chip>
      </div>
      <div class="fitted-table payslip-table">
        <DataGrid
          label="Who gets which pages"
          columns={gridColumns(files)}
          rows={shown}
          rowsInView={ROWS_IN_VIEW}
          selected={selected === -1 ? null : selected}
          onSelect={(index) => selectRow(shown[index].key)}
        />
      </div>
      <PagePanel />
    </>
  );
}

/** Step three: who gets which pages, shown before anything is written, with the pages to check. */
export function ReviewStep() {
  const current = review.value;
  const found = analysis.value;

  // The button that finds the payslips sits beside or below the steps, so what it found is brought
  // into view: once for each analysis, and not again when one that had lapsed stands once more.
  const broughtIntoView = useRef<PayslipAnalysis | null>(null);
  useEffect(() => {
    if (found === null || broughtIntoView.current === found) return;
    broughtIntoView.current = found;
    const step = document.getElementById(ANCHOR);
    // With the settings beside it the page goes no further than the whole step needs: any further, and
    // the end of the workspace would push the top of the settings out of the window.
    step?.scrollIntoView({ block: matchMedia(SIDE_BY_SIDE).matches ? 'nearest' : 'start' });
    // Where a page waits for a decision, the choice for the first of them is the next thing to do. Not for a visitor
    // who has gone elsewhere while the pages were read: what has the focus by the button is where the tool put it.
    const whole = step?.closest('.workspace');
    if (mayFocusFound(whole?.querySelector('.side-actions'), whole?.querySelector('.workspace-bar'))) {
      focusWithRing(step?.querySelector('.payslip-page select'));
    }
  }, [found]);

  const waiting =
    activity.value?.name === 'finding'
      ? 'Reading the pages and matching them to the list.'
      : analysisStale.value
        ? 'The PDFs or the list have changed since the payslips were found. Find them again.'
        : 'Press “Find payslips” to see who gets which pages. Nothing is written before you have checked.';
  const state = current === null ? 'waiting' : current.undecided.length === 0 ? 'done' : 'open';
  const { name, id } = columns.value;

  return (
    <Step number={3} title="Check the split" state={state} waiting={waiting} anchor={ANCHOR}>
      {/* These two are here from the start and empty, so that what comes in them is read out. */}
      <LiveArea class="workspace-found">{current !== null && reviewSentence(current, employees.value.length)}</LiveArea>
      <LiveArea class="payslip-told">
        {current !== null && found !== null && (
          <ToDecide waitingPages={current.undecided.length} idsUnseen={id !== undefined && noIdFound(found, name !== undefined)} />
        )}
      </LiveArea>
      {current !== null && found !== null && <Split files={found.files} />}
    </Step>
  );
}

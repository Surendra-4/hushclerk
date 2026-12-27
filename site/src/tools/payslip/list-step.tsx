import { formatBytes, pickFiles } from '@odt/app-kit';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Switch } from '../../ui/check';
import { Dropzone } from '../../ui/dropzone';
import { Field, Select } from '../../ui/field';
import { firstControl } from '../../ui/first-control';
import { focusNext } from '../../ui/focus-next';
import { bringIntoView } from '../../ui/into-view';
import { LiveArea } from '../../ui/live-area';
import { Notice } from '../../ui/notice';
import { ProblemNotice } from '../../ui/problem-notice';
import { Waiting } from '../../ui/waiting';
import { ColumnSelect } from './column-select';
import type { ListColumns, ListTable } from './columns';
import { maskPassword, passwordOf } from './passwords';
import { StepFile } from './step-file';
import { Step } from './step';
import {
  addList,
  columns,
  dateForm,
  dismissUnusedList,
  employees,
  headerRow,
  list,
  LIST_TYPES,
  openSheet,
  pdfReady,
  pdfs,
  readingPdfs,
  readingUnused,
  rowsLeftOut,
  setHeaderRow,
  sheetIndex,
  table,
  unusedList,
  takeUnusedList,
} from './store';
import { listKept, listNotRead, listSentence } from './words';

/** How many rows of the list are shown for the visitor to recognise it by. */
const SAMPLE_ROWS = 6;

const ROLES: readonly (readonly [keyof ListColumns, string])[] = [
  ['name', 'Name'],
  ['id', 'ID'],
  ['password', 'Password'],
];

/** The first rows of the list, with the chosen columns marked. A password is never shown whole. */
function Sample({ sheet }: { sheet: ListTable }) {
  const chosen = columns.value;
  const shown = sheet.rows.slice(0, SAMPLE_ROWS);
  return (
    <div class="payslip-sample scroll" role="region" aria-label="The first rows of the list" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {sheet.headers.map((heading, column) => (
              <th key={column} scope="col">
                {heading}
                {ROLES.filter(([kind]) => chosen[kind] === column).map(([kind, role]) => (
                  <Badge key={kind} tone="accent">
                    {role}
                  </Badge>
                ))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, index) => (
            <tr key={index}>
              {sheet.headers.map((_, column) => {
                const text = row[column] ?? '';
                return <td key={column}>{column === chosen.password ? maskPassword(passwordOf(text, dateForm.value)) : text}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** How the list is laid out: its sheet, its header row and its three columns. */
function Layout() {
  const sheets = list.value?.sheets ?? [];
  return (
    <>
      <div class="payslip-list-setup">
        {sheets.length > 1 && (
          <Field label="Sheet">
            <Select value={String(sheetIndex.value)} onChange={(event) => openSheet(Number(event.currentTarget.value))}>
              {sheets.map((entry, index) => (
                <option key={index} value={index}>
                  {entry.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Switch checked={headerRow.value} onChange={(event) => setHeaderRow(event.currentTarget.checked)}>
          The first row holds the column titles
        </Switch>
      </div>
      <div class="payslip-columns">
        <Field label="Name">
          <ColumnSelect kind="name" />
        </Field>
        <Field label="Employee ID">
          <ColumnSelect kind="id" />
        </Field>
        <Field label="Password" hint="Needed only to lock the payslips.">
          <ColumnSelect kind="password" />
        </Field>
      </div>
    </>
  );
}

/** The file of the list, or the panel that asks for one. */
function ListFile() {
  const current = list.value;
  if (current === null) {
    return (
      <Dropzone
        layout="compact"
        accept={LIST_TYPES}
        prompt="An Excel or CSV file with a row for each employee: name, employee ID and password"
        onFiles={(offered) => addList(offered)}
      />
    );
  }

  const openAnother = async (): Promise<void> => {
    const picked = await pickFiles({ accept: LIST_TYPES.join(',') });
    if (picked.length > 0) addList(picked);
  };

  return (
    <>
      <StepFile title={current.file.name} fileName={current.file.name} facts={formatBytes(current.file.size)}>
        <Button size="sm" icon="folder" onClick={() => void openAnother()}>
          Open another list
        </Button>
      </StepFile>
      {current.sheets === null && current.failure === null && <Waiting quiet>Reading the list</Waiting>}
      {current.failure !== null && <ProblemNotice problem={current.failure} />}
    </>
  );
}

/** The note of a list not used that was last read out. */
let announced: unknown = null;

/**
 * List files that were added and not taken: which, and the way to take the one after all. It stands beside the
 * list the job has, in the second step or on the opening panel, until it is answered, and is brought into view
 * where it comes.
 */
export function UnusedList() {
  const unused = unusedList.value;
  const reading = readingPdfs.value;
  const taking = readingUnused.value;
  const note = useRef<HTMLDivElement>(null);
  // A note that was read out on the opening panel stands in the step from the start: it is not read again, and
  // the page is not moved to it. Any other comes in a place that was drawn empty first, so that it is read out.
  const [carried] = useState(() => (unused !== null && unused === announced ? unused : null));
  const shown = useRef<typeof unused>(carried);
  const [drawn, setDrawn] = useState(carried !== null);
  useEffect(() => setDrawn(true), []);
  useEffect(() => {
    if (unused === null || note.current === null || shown.current === unused) return;
    announced = unused;
    bringIntoView(note.current);
    // Once more when the PDFs that came with it are read: the step above has grown by then.
    if (!reading) shown.current = unused;
  }, [unused, reading, drawn]);
  const failure = unused?.failure;
  const words =
    unused === null
      ? null
      : failure === undefined
        ? listKept(unused.files.map(({ name }) => name), unused.current, pdfReady.value)
        : listNotRead(unused.files[0].name, unused.current, failure);

  /** Does what a button of the note says. The button goes with that, and the keys go on to the one that adds a list or a file. */
  const answer = async (button: Element, act: () => void | Promise<void>): Promise<void> => {
    const step = button.closest('section');
    const start = button.closest('.tool-start');
    await act();
    focusNext(() => firstControl(step?.querySelector('.workspace-actions') ?? start?.querySelector('.dropzone') ?? null));
  };

  return (
    <LiveArea>
      {drawn && words !== null && (
        <div ref={note} class="payslip-unused">
          <Notice tone={failure === undefined ? undefined : 'warning'} title={words.message}>
            {words.advice !== undefined && <p>{words.advice}</p>}
            {/* While the file is read only the button's new words are read out, and not the whole note again. */}
            <div class="notice-actions" aria-atomic={taking ? 'false' : undefined}>
              {words.action !== undefined && (
                <Button size="sm" busy={taking} onClick={(event) => void answer(event.currentTarget, takeUnusedList)}>
                  {taking ? words.reading : words.action}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={(event) => void answer(event.currentTarget, dismissUnusedList)}>
                Dismiss
              </Button>
            </div>
          </Notice>
        </div>
      )}
    </LiveArea>
  );
}

/** Step two: the employee list, and which of its columns say who is who. */
export function ListStep() {
  const open = pdfReady.value;
  const sheet = open ? table.value : null;
  const { name, id } = columns.value;
  const chosen = name !== undefined || id !== undefined;
  const waiting = !readingPdfs.value
    ? 'This step opens once there is a payroll PDF that can be read.'
    : `This step opens once the ${pdfs.value.length === 1 ? 'PDF has' : 'PDFs have'} been read.`;

  return (
    <Step
      number={2}
      title="Employee list"
      state={!open ? 'waiting' : employees.value.length > 0 ? 'done' : 'open'}
      waiting={waiting}
    >
      {open && <ListFile />}
      <UnusedList />
      {sheet !== null && <Layout />}
      {sheet !== null && !chosen && (
        <p class="field-error" role="alert">
          Choose the column that holds the name or the employee ID. One of the two is needed to find each employee’s
          pages.
        </p>
      )}
      {/* Here from the start and empty, so that what comes in it is read out. */}
      <LiveArea class="payslip-count">
        {sheet !== null && chosen && listSentence(employees.value.length, rowsLeftOut.value, SAMPLE_ROWS)}
      </LiveArea>
      {sheet !== null && <Sample sheet={sheet} />}
    </Step>
  );
}

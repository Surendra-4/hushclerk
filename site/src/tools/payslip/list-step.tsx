import { formatBytes, pickFiles } from '@odt/app-kit';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Switch } from '../../ui/check';
import { Dropzone } from '../../ui/dropzone';
import { Field, Select } from '../../ui/field';
import { LiveArea } from '../../ui/live-area';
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
  employees,
  headerRow,
  list,
  LIST_TYPES,
  openSheet,
  pdfReady,
  pdfs,
  readingPdfs,
  rowsLeftOut,
  setHeaderRow,
  sheetIndex,
  table,
} from './store';
import { listSentence } from './words';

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

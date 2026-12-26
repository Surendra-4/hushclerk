import { formatBytes, pickFiles } from '@odt/app-kit';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Switch } from '../../ui/check';
import { Dropzone } from '../../ui/dropzone';
import { Field, Select } from '../../ui/field';
import { counted } from '../../ui/format-count';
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

/** How the list is laid out: its sheet, its header row and its three columns, and who was read from it. */
function Layout({ sheet }: { sheet: ListTable }) {
  const sheets = list.value?.sheets ?? [];
  const { name, id } = columns.value;
  const count = employees.value.length;
  const leftOut = rowsLeftOut.value;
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
          The first row is a header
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
      {name === undefined && id === undefined ? (
        <p class="field-error" role="alert">
          Choose the column that holds the name or the employee ID. One of the two is needed to find each employee’s
          pages.
        </p>
      ) : (
        <p class="payslip-count" role="status">
          {count === 0
            ? 'No employee was read: the chosen columns are empty in every row.'
            : `${counted(count, 'employee')} read from this list.`}
          {leftOut > 0 &&
            ` ${counted(leftOut, 'row has', 'rows have')} neither a name nor an ID and ${leftOut === 1 ? 'is' : 'are'} left out.`}
        </p>
      )}
      <Sample sheet={sheet} />
    </>
  );
}

/** Step two: the employee list, and which of its columns say who is who. */
export function ListStep() {
  const current = list.value;
  const sheet = table.value;

  if (!pdfReady.value) {
    const waiting = !readingPdfs.value
      ? 'This step opens once there is a payroll PDF that can be read.'
      : `This step opens once the ${pdfs.value.length === 1 ? 'PDF has' : 'PDFs have'} been read.`;
    return <Step number={2} title="Employee list" state="waiting" waiting={waiting} />;
  }

  const openAnother = async (): Promise<void> => {
    const picked = await pickFiles({ accept: LIST_TYPES.join(',') });
    if (picked.length > 0) addList(picked);
  };

  return (
    <Step number={2} title="Employee list" state={employees.value.length > 0 ? 'done' : 'open'}>
      {current === null ? (
        <Dropzone
          layout="compact"
          accept={LIST_TYPES}
          prompt="An Excel or CSV file with a row for each employee: name, employee ID and password"
          onFiles={(offered) => addList(offered)}
        />
      ) : (
        <>
          <StepFile title={current.file.name} fileName={current.file.name} facts={formatBytes(current.file.size)}>
            <Button size="sm" icon="folder" onClick={() => void openAnother()}>
              Open another list
            </Button>
          </StepFile>
          {current.sheets === null && current.failure === null && <Waiting>Reading the list</Waiting>}
          {current.failure !== null && <ProblemNotice problem={current.failure} />}
          {sheet !== null && <Layout sheet={sheet} />}
        </>
      )}
    </Step>
  );
}

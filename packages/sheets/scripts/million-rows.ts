/**
 * Writes a million-row sheet and reports how long it took and how much memory the process needed.
 * Run on the server, from the project folder:
 *
 *     npx tsx packages/sheets/scripts/million-rows.ts [rows] [output.xlsx]
 */
import { writeFile } from 'node:fs/promises';
import { writeXlsx, type CellValue, type SheetColumn } from '../src/index';

const rowCount = Number(process.argv[2] ?? 1_000_000);
const outputPath = process.argv[3];

const columns: SheetColumn[] = [
  { header: 'ID', type: 'text' },
  { header: 'Name' },
  { header: 'Department' },
  { header: 'Salary', type: 'number' },
  { header: 'Rate' },
  { header: 'Active', type: 'boolean' },
  { header: 'Joined', type: 'date' },
  { header: 'Last seen', type: 'datetime' },
  { header: 'Note' },
  { header: 'Score' },
];

const departments = ['Accounts', 'Operations', 'Sales & Marketing', 'Research', 'Human Resources'];
const firstDay = Date.UTC(2000, 0, 1);

function* rows(): Generator<CellValue[]> {
  for (let n = 1; n <= rowCount; n++) {
    yield [
      String(n).padStart(8, '0'),
      `Employee ${n} <${n % 97}>`,
      departments[n % departments.length],
      30_000 + (n % 5000) * 7,
      (n % 1000) / 37,
      n % 3 !== 0,
      new Date(firstDay + (n % 9000) * 86_400_000),
      new Date(firstDay + n * 61_000),
      n % 10 === 0 ? null : `Note for row ${n}: nothing to report`,
      n % 7 === 0 ? null : n * 1.5,
    ];
  }
}

const started = performance.now();
const workbook = await writeXlsx([{ name: 'Employees', columns, rows: rows() }]);
const seconds = (performance.now() - started) / 1000;
const megabytes = (bytes: number): string => `${(bytes / (1 << 20)).toFixed(1)} MB`;

process.stdout.write(
  `${rowCount} rows x ${columns.length} columns: ${seconds.toFixed(1)} s, ` +
    `workbook ${megabytes(workbook.size)}, peak resident memory ${megabytes(process.resourceUsage().maxRSS * 1024)}\n`,
);
if (outputPath !== undefined) await writeFile(outputPath, workbook.stream());

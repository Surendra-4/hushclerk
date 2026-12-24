/**
 * Times the things a visitor waits for: opening a database, scrolling through its largest table,
 * and exporting it.
 *
 *   npx tsx packages/access/scripts/benchmark.ts <file> [password]
 */
import { openAsBlob } from 'node:fs';
import { exportTables, openDatabase, readRows, type OpenProgress } from '../src/index';

const PAGE_ROWS = 200;
const RANDOM_PAGES = 500;
const MEGABYTE = 1024 * 1024;

const megabytes = (bytes: number): string => `${(bytes / MEGABYTE).toFixed(1)} MB`;
const seconds = (milliseconds: number): string => `${(milliseconds / 1000).toFixed(2)} s`;

async function timed<T>(work: () => T | Promise<T>): Promise<{ result: T; elapsed: number }> {
  const start = performance.now();
  const result = await work();
  return { result, elapsed: performance.now() - start };
}

const [path, password] = process.argv.slice(2);
if (path === undefined) throw new Error('usage: benchmark.ts <file> [password]');

const file = await openAsBlob(path);
const phaseEnd = new Map<OpenProgress['phase'], number>();
const opening = performance.now();
const { result: info, elapsed: openTime } = await timed(() =>
  openDatabase(file, { password }, (progress) => phaseEnd.set(progress.phase, performance.now() - opening)),
);
const readTime = phaseEnd.get('reading') ?? 0;
const decryptTime = (phaseEnd.get('decrypting') ?? readTime) - readTime;
const totalRows = info.tables.reduce((sum, table) => sum + table.rowCount, 0);
console.log(`${path}: ${megabytes(file.size)}, ${info.format}`);
console.log(
  `open: ${seconds(openTime)} (read ${seconds(readTime)}, decrypt ${seconds(decryptTime)}, ` +
    `catalog and row counts ${seconds(openTime - readTime - decryptTime)}); ` +
    `${info.tables.length} tables, ${totalRows} rows`,
);

const largest = info.tables.reduce((a, b) => (b.rowCount > a.rowCount ? b : a));
console.log(`largest table: ${largest.name}, ${largest.rowCount} rows x ${largest.columns.length} columns`);

const { elapsed: scanTime } = await timed(() => {
  for (let offset = 0; offset < largest.rowCount; offset += PAGE_ROWS) readRows(info.id, largest.name, offset, PAGE_ROWS);
});
console.log(
  `every page of ${PAGE_ROWS} rows in turn: ${seconds(scanTime)}, ` +
    `${Math.round(largest.rowCount / (scanTime / 1000))} rows/s, ` +
    `${((scanTime / Math.ceil(largest.rowCount / PAGE_ROWS)) || 0).toFixed(2)} ms a page`,
);

const pageTimes: number[] = [];
for (let page = 0; page < RANDOM_PAGES; page++) {
  const offset = Math.floor(Math.random() * Math.max(1, largest.rowCount - PAGE_ROWS));
  const start = performance.now();
  readRows(info.id, largest.name, offset, PAGE_ROWS);
  pageTimes.push(performance.now() - start);
}
pageTimes.sort((a, b) => a - b);
console.log(
  `${RANDOM_PAGES} pages at random offsets: median ${pageTimes[RANDOM_PAGES >> 1].toFixed(2)} ms, ` +
    `slowest ${pageTimes[RANDOM_PAGES - 1].toFixed(2)} ms`,
);

for (const [what, options] of [
  [`${largest.name} to .xlsx`, { format: 'xlsx', tables: [largest.name] }],
  [`${largest.name} to .csv`, { format: 'csv', tables: [largest.name] }],
  ['every table to .xlsx', { format: 'xlsx' }],
] as const) {
  const { result, elapsed } = await timed(() => exportTables(info.id, options));
  console.log(
    `export ${what}: ${seconds(elapsed)}, ${megabytes(result.blob.size)}, ` +
      `${result.truncatedCells} cells cut, ${result.unreadableCells} unreadable`,
  );
}
console.log(`peak memory: ${megabytes(process.resourceUsage().maxRSS * 1024)}`);

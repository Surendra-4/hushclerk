/**
 * Measures one page of each kind on the live site with Lighthouse and holds it to its budget.
 *
 *   npm ci --prefix ops/lighthouse
 *   node ops/lighthouse/run.ts [--runs=3]
 *
 * Needs Chrome on the machine. A page that falls short the first time is measured three times, and the
 * middle figure counts. The reports are kept in ops/lighthouse/reports: the .html ones are for reading.
 *
 * CHROME_PATH names a Chrome that is not where one is looked for, and LIGHTHOUSE_CHROME_FLAGS holds more flags
 * for it: --no-sandbox on a server that does not let a program make the sandbox Chrome asks for.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { report, summarize } from '../src/actions.ts';
import { LIVE } from '../src/address.ts';
import { measured, median, shortfalls, table } from '../src/lighthouse.ts';
import type { LighthouseReport, Measured } from '../src/lighthouse.ts';
import { lowest, pages } from './budgets.ts';

const ENOUGH = 3;

const { values } = parseArgs({ options: { runs: { type: 'string', default: '1' } } });
const chromeFlags = ['--headless=new', process.env.LIGHTHOUSE_CHROME_FLAGS].filter(Boolean).join(' ');
const here = new URL('.', import.meta.url);
const lighthouse = fileURLToPath(new URL('node_modules/lighthouse/cli/index.js', here));
mkdirSync(new URL('reports/', here), { recursive: true });

function measure(name: string, path: string, run: number): Measured {
  const file = fileURLToPath(new URL(`reports/${name}-${run}`, here));
  const { status, stderr, error } = spawnSync(
    process.execPath,
    [lighthouse, new URL(path, LIVE).href, '--quiet', '--output=json,html', `--output-path=${file}`, `--chrome-flags=${chromeFlags}`],
    { encoding: 'utf8', timeout: 180_000 },
  );
  if (status !== 0) throw new Error(`Lighthouse could not measure ${path}: ${error?.message ?? stderr.slice(-1500)}`);
  return measured(JSON.parse(readFileSync(`${file}.report.json`, 'utf8')) as LighthouseReport);
}

const rows = pages.map((page) => {
  const first = measure(page.name, page.path, 1);
  const wanted = shortfalls(page, first, lowest).length > 0 ? Math.max(ENOUGH, Number(values.runs)) : Number(values.runs);
  const runs = [first];
  while (runs.length < wanted) runs.push(measure(page.name, page.path, runs.length + 1));
  return { ...page, found: median(runs) };
});

console.log(table(rows));
summarize(table(rows));
report('Lighthouse', rows.flatMap((row) => shortfalls(row, row.found, lowest)));

/**
 * Says which tests a run skipped and why, and fails if it skipped one that it should have run.
 *
 *   npx vitest run --reporter=default --reporter=json --outputFile.json=results.json
 *   node ops/skipped-tests.ts results.json --have=readers,chromium
 *
 * Reads the JSON report of Vitest or of Playwright. `--have` names what this machine has: see `needs`
 * in src/skipped.ts.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { report, summarize } from './src/actions.ts';
import { account, needs, readResults } from './src/skipped.ts';
import type { Need } from './src/skipped.ts';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { have: { type: 'string', default: '' } } });
const [file] = positionals;
if (file === undefined) throw new Error('Name the JSON report of the run.');
const have = values.have.split(',').filter(Boolean);
const unknown = have.filter((name) => !(name in needs));
if (unknown.length > 0) throw new Error(`--have takes ${Object.keys(needs).join(', ')}, not ${unknown.join(', ')}.`);

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const { summary, problems } = account(readResults(JSON.parse(readFileSync(file, 'utf8')), root), new Set(have as Need[]));
console.log(summary);
summarize(summary);
report('Skipped tests', problems);

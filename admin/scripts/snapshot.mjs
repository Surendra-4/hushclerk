/**
 * Takes the figures through the signed-in Vercel command-line tool and writes admin/data/snapshot.json, which a
 * deployment without VERCEL_STATS_TOKEN shows. Run it just before publishing the admin page. The file is not
 * committed (the repository is public) but is uploaded with the deployment: see ../.vercelignore.
 *
 *   node admin/scripts/snapshot.mjs                 the days of Asia/Kolkata
 *   node admin/scripts/snapshot.mjs --tz Europe/Paris
 *
 * It asks only to read. VERCEL_BIN names another tool than ~/.local/npm-global/bin/vercel.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { collect } from '../lib/collect.js';
import { DEFAULT_ZONE, METRICS_PATH } from '../lib/config.js';
import { MetricsError } from '../lib/metrics-api.js';
import { isWhole } from '../lib/shape.js';
import { validZone } from '../lib/time.js';

/** The tool starts anew for every question, so fewer are asked at once than the function asks. */
const AT_ONCE = 3;

/**
 * Asks one question as `vercel api` does it, with the body in a file of `folder`.
 * @param {{ bin: string, folder: string, run?: (bin: string, args: string[], options: object) => Promise<{ stdout: string }> }} of
 */
export function commandLine({ bin, folder, run = promisify(execFile) }) {
  let asked = 0;
  return async (/** @type {object} */ body) => {
    const file = join(folder, `question-${(asked += 1)}.json`);
    await writeFile(file, JSON.stringify(body));
    let stdout;
    try {
      ({ stdout } = await run(bin, ['api', METRICS_PATH, '-X', 'POST', '--input', file, '--raw'], { timeout: 60_000, maxBuffer: 16e6 }));
    } catch (error) {
      const said = String(/** @type {any} */ (error).stderr ?? '').split('\n').find((line) => line.startsWith('Error'));
      throw new Error(`The Vercel tool could not get an answer. ${said ?? /** @type {Error} */ (error).message}`);
    }
    return JSON.parse(stdout);
  };
}

/**
 * @param {{ ask: (body: object) => Promise<unknown>, zone: string, now: number }} of
 */
export async function takeSnapshot({ ask, zone, now }) {
  return { mode: /** @type {const} */ ('snapshot'), ...(await collect({ part: 'all', zone, now, ask, atOnce: AT_ONCE })) };
}

async function main() {
  const at = process.argv.indexOf('--tz');
  const zone = validZone(at > 0 ? process.argv[at + 1] : DEFAULT_ZONE);
  const bin = process.env.VERCEL_BIN || join(homedir(), '.local/npm-global/bin/vercel');
  const folder = await mkdtemp(join(tmpdir(), 'hushclerk-snapshot-'));
  try {
    const snapshot = await takeSnapshot({ ask: commandLine({ bin, folder }), zone, now: Date.now() });
    if (!isWhole(snapshot)) throw new Error('The answers did not make a whole page: nothing was written.');
    const data = new URL('../data/', import.meta.url);
    await mkdir(data, { recursive: true });
    // Written beside it and moved over it, so that a run that is broken off leaves no half file to be published.
    const file = fileURLToPath(new URL('snapshot.json', data));
    await writeFile(`${file}.part`, JSON.stringify(snapshot));
    await rename(`${file}.part`, file);
    const { month } = snapshot.totals;
    console.log(`Wrote ${file}: ${month.visitors} visitors and ${month.views} page views in 30 days, days of ${zone}, taken ${snapshot.generatedAt}.`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main().catch((error) => {
    const unreadable = error instanceof MetricsError && error.code === 'bad_answer';
    console.error(unreadable ? 'The API’s answer could not be read: nothing was written.' : error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

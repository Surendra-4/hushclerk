import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { METRICS_PATH } from '../lib/config.js';
import { isWhole } from '../lib/shape.js';
import { statsHandler } from '../lib/stats.js';
import { commandLine, takeSnapshot } from '../scripts/snapshot.mjs';
import { answer, quiet } from './fixtures/fake-metrics.js';

const NOW = Date.parse('2026-12-28T22:30:00.000Z');

/** The Vercel tool as the script runs it: it reads the body from the file and writes the answer out. */
function tool(calls: string[][] = []) {
  return async (bin: string, args: string[]) => {
    calls.push([bin, ...args]);
    const body = JSON.parse(readFileSync(args[args.indexOf('--input') + 1], 'utf8'));
    return { stdout: `${JSON.stringify(answer(quiet(NOW), body).body)}\n` };
  };
}

describe('the snapshot', () => {
  const folder = mkdtempSync(join(tmpdir(), 'admin-snapshot-'));

  it('asks through the signed-in tool, only to read, and the function takes what it writes', async () => {
    const calls: string[][] = [];
    const ask = commandLine({ bin: '/somewhere/vercel', folder, run: tool(calls) });
    const snapshot = await takeSnapshot({ ask, zone: 'Asia/Kolkata', now: NOW });
    expect(calls).toHaveLength(14);
    for (const call of calls) {
      expect(call).toEqual(['/somewhere/vercel', 'api', METRICS_PATH, '-X', 'POST', '--input', expect.stringContaining(folder), '--raw']);
    }
    expect(snapshot).toMatchObject({ mode: 'snapshot', part: 'all', timeZone: 'Asia/Kolkata', generatedAt: '2026-12-28T22:30:00.000Z' });
    expect(snapshot.totals.month).toMatchObject({ visitors: 9, views: 14 });
    // As it is written to the file and read back.
    const written = JSON.parse(JSON.stringify(snapshot));
    expect(isWhole(written)).toBe(true);
    const handler = statsHandler({ env: {}, snapshot: async () => written });
    const host = 'hushclerk-admin-surendras-projects-33d37bc6.vercel.app';
    const response = await handler(new Request(`https://${host}/api/stats`, { headers: { host } }));
    expect(await response.json()).toEqual(written);
  });

  it('says what the tool said when it could not get an answer', async () => {
    const run = async () => {
      throw Object.assign(new Error('Command failed'), { stderr: 'Vercel CLI 99\nError: The token is not valid (403)\n' });
    };
    await expect(commandLine({ bin: 'vercel', folder, run })({})).rejects.toThrow('The Vercel tool could not get an answer. Error: The token is not valid (403)');
  });

  it('is written where git does not take it: the repository is public', () => {
    expect(readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8').split('\n')).toContain('/admin/data/');
  });
});

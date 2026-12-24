/**
 * Times the engine on real files, one after another in one process, the way the site's worker
 * runs a folder: scan every file, then apply.
 *
 *   npx tsx packages/replace/scripts/corpus/timing.ts <text a path must contain> [more texts]
 *
 * Two sets of rules are timed. "light" is one rename that few texts hold, which is the usual
 * job: nearly all the time goes into reading the file. "heavy" is the harness's main set, which
 * finds something in almost every paragraph and cell and so rewrites almost every part.
 * Processor time is given next to elapsed time, because the machine is shared.
 */
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { apply, defaultOptions, scan } from '../../src/index';
import type { OfficeKind, Rule } from '../../src/types';
import { CORPUS_ROOT, listCorpus, loadRuleSets } from './files';

const LIGHT: readonly Rule[] = [
  { find: 'Department', replace: 'Ministry', matchCase: false, wholeWord: false, regex: false },
];
const HEAVY = loadRuleSets().main.rules;

interface Clock {
  wall: number;
  cpu: number;
}

interface Tally {
  files: number;
  bytes: number;
  matches: { light: number; heavy: number };
  time: Record<'lightScan' | 'lightApply' | 'heavyScan' | 'heavyApply', Clock>;
  /** Elapsed milliseconds of scan plus apply under the light rules, file by file. */
  perFile: number[];
}

function emptyTally(): Tally {
  const clock = (): Clock => ({ wall: 0, cpu: 0 });
  return {
    files: 0,
    bytes: 0,
    matches: { light: 0, heavy: 0 },
    time: { lightScan: clock(), lightApply: clock(), heavyScan: clock(), heavyApply: clock() },
    perFile: [],
  };
}

async function timed<T>(clock: Clock, run: () => Promise<T>): Promise<T> {
  const cpu = process.cpuUsage();
  const wall = performance.now();
  const value = await run();
  const used = process.cpuUsage(cpu);
  clock.wall += performance.now() - wall;
  clock.cpu += (used.user + used.system) / 1000;
  return value;
}

function rate(tally: Tally, clock: Clock): string {
  const megabytes = tally.bytes / (1024 * 1024);
  const perSecond = (milliseconds: number): string =>
    `${((tally.files * 1000) / milliseconds).toFixed(1)} files/s, ${((megabytes * 1000) / milliseconds).toFixed(1)} MB/s`;
  return `${(clock.cpu / 1000).toFixed(1)} s of processor (${perSecond(clock.cpu)}), ${(clock.wall / 1000).toFixed(1)} s elapsed (${perSecond(clock.wall)})`;
}

function percentile(sorted: readonly number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
}

const wanted = process.argv.slice(2);
const files = listCorpus().filter((file) => wanted.some((text) => file.path.includes(text)));
const tallies = new Map<OfficeKind, Tally>();

for (const file of files) {
  const name = basename(file.path);
  const blob = new Blob([readFileSync(join(CORPUS_ROOT, file.path))]);
  const probe = await scan(blob, name, [], defaultOptions);
  if (probe.kind === null) continue;
  let tally = tallies.get(probe.kind);
  if (tally === undefined) {
    tally = emptyTally();
    tallies.set(probe.kind, tally);
  }
  const { time } = tally;
  const started = performance.now();
  const light = await timed(time.lightScan, () => scan(blob, name, LIGHT, defaultOptions));
  await timed(time.lightApply, () => apply(blob, name, LIGHT, defaultOptions));
  tally.perFile.push(performance.now() - started);
  const heavy = await timed(time.heavyScan, () => scan(blob, name, HEAVY, defaultOptions));
  await timed(time.heavyApply, () => apply(blob, name, HEAVY, defaultOptions));
  tally.files += 1;
  tally.bytes += file.bytes;
  tally.matches.light += light.matches.length;
  tally.matches.heavy += heavy.matches.length;
}

for (const [kind, tally] of tallies) {
  const sorted = [...tally.perFile].sort((a, b) => a - b);
  console.log(`${kind}: ${tally.files} files, ${(tally.bytes / (1024 * 1024)).toFixed(1)} MB`);
  console.log(`  light rules, ${tally.matches.light} matches`);
  console.log(`    scan   ${rate(tally, tally.time.lightScan)}`);
  console.log(`    apply  ${rate(tally, tally.time.lightApply)}`);
  console.log(
    `    scan and apply of one file, elapsed: median ${percentile(sorted, 0.5).toFixed(0)} ms, nine in ten under ${percentile(sorted, 0.9).toFixed(0)} ms, slowest ${sorted[sorted.length - 1].toFixed(0)} ms`,
  );
  console.log(`  heavy rules, ${tally.matches.heavy} matches`);
  console.log(`    scan   ${rate(tally, tally.time.heavyScan)}`);
  console.log(`    apply  ${rate(tally, tally.time.heavyApply)}`);
}

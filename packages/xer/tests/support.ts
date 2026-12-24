import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readXer } from '../src/index';
import type { Activity, Project, ReadXerOptions, XerFile } from '../src/index';

const FIXTURE = fileURLToPath(new URL('./fixtures/synthetic.xer', import.meta.url));
const CORPUS = fileURLToPath(new URL('../corpus', import.meta.url));

/**
 * tests/fixtures/synthetic.xer: a small schedule written by hand, in Windows-1252 with CR LF,
 * whose every date was worked out on paper from its four calendars. The tests that use it say
 * how each expected value follows.
 *
 * DEPOT (data date Monday 16 March 2026 08:00, critical at 8 h of float or less):
 *
 *     A1000 start milestone, done           A1050 Coffrage, 6-day 10 h calendar
 *     A1010 Excavation, done, was suspended A1060 Ferraillage, two constraints
 *     A1020 Béton de propreté, in progress  A1070 finish milestone
 *     A1030 Fondations                      A1080 Remblais, project calendar with a base
 *     A1040 Cure, 24-hour calendar          A1090 finish milestone, the project's end
 *     A1100 level of effort, in progress    A1110 WBS summary     A1120 resource dependent, ALAP
 *
 * ANNEX is critical by longest path and hangs off A1090 by a relationship between projects.
 * SUPPLY was not exported: only its one activity that DEPOT depends on is in the file.
 */
export function fixtureBytes(): Uint8Array {
  return new Uint8Array(readFileSync(FIXTURE));
}

export function readFixture(options?: ReadXerOptions): XerFile {
  return readXer(fixtureBytes(), options);
}

/** The Date the model holds for a wall-clock time written as "2026-03-16 08:00". */
export function at(wallClock: string): Date {
  return new Date(`${wallClock.replace(' ', 'T')}:00Z`);
}

export function projectOf(file: XerFile, projectId: string): Project {
  const project = [...file.projects, ...file.externalProjects].find((candidate) => candidate.projectId === projectId);
  if (project === undefined) throw new Error(`No project ${projectId} in the file`);
  return project;
}

export function activityOf(file: XerFile, activityId: string): Activity {
  for (const project of [...file.projects, ...file.externalProjects]) {
    const activity = project.activities.find((candidate) => candidate.activityId === activityId);
    if (activity !== undefined) return activity;
  }
  throw new Error(`No activity ${activityId} in the file`);
}

/** The text of an XER file written inline: each line is its values, joined here with tabs. */
export function xerText(lines: readonly (readonly string[])[], lineBreak = '\r\n'): string {
  return lines.map((values) => values.join('\t')).join(lineBreak) + lineBreak;
}

/** The same as bytes, one per character, so that "\xe9" is the Windows-1252 é. */
export function xerBytes(lines: readonly (readonly string[])[], lineBreak = '\r\n'): Uint8Array {
  return Uint8Array.from(xerText(lines, lineBreak), (character) => character.charCodeAt(0));
}

export const HEADER = ['ERMHDR', '21.12', '2026-01-05', 'Project', 'admin', 'Admin', 'dbxDatabaseNoName', 'Project Management', 'USD'];

/** Whether scripts/fetch-corpus.sh has been run: the folder alone does not say, other tests keep files there too. */
export const hasCorpus = existsSync(join(CORPUS, 'MutahirAbbas__xer-checker/data__CCA_R03_dt_24Oct11SC.xer'));

/** Every .xer under corpus/, as paths relative to it. */
export function corpusFiles(): string[] {
  const files: string[] = [];
  const walk = (folder: string, prefix: string): void => {
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path, `${prefix}${name}/`);
      else if (name.toLowerCase().endsWith('.xer')) files.push(`${prefix}${name}`);
    }
  };
  walk(CORPUS, '');
  return files;
}

export function corpusBytes(file: string): Uint8Array {
  return new Uint8Array(readFileSync(join(CORPUS, file)));
}

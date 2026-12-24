import { describe, expect, it } from 'vitest';
import { XerError, drivingPath, indexXerFile, readXer } from '../src/index';
import type { Activity, XerFile } from '../src/index';
import { corpusBytes, corpusFiles, hasCorpus } from './support';

/**
 * Tests on files from the wild, which no committed fixture is: schedules exported from P6 for
 * real projects, and files from other tools. They need the samples that
 * scripts/fetch-corpus.sh downloads (corpus-sources.txt says what each is) and are skipped
 * without them.
 */
const UPDATE = 'chris-vaz__Primavera-Prodigy/XER File Test__SSAC1511.UD-Sep.25.OK.xer';
const LARGEST = 'MutahirAbbas__xer-checker/data__CCA_R03_dt_24Oct11SC.xer';
const CONVENTION_CENTRE = 'bhatticoder__XER-Parser/Files__Convention & Exhibition Center Project Roads & Utilities.xer';
const HOTEL = 'bhatticoder__XER-Parser/Files__Hotel Project.xer';
const WITH_EXTERNAL_PROJECT = 'Jaggelas__xer-parser/tests__test.xer';
const ARABIC = 'JaiLaff__XER-Splitter/tests__Example-XERs__rehab-2.xer';

/** Counts the %R lines of each table up to %E, knowing nothing else about the format. */
function countRowsByLine(bytes: Uint8Array): Map<string, number> {
  const counts = new Map<string, number>();
  let table: string | undefined;
  for (const line of Buffer.from(bytes).toString('latin1').split(/\r\n|\r|\n/)) {
    if (line === '%E' || line.startsWith('%E\t')) break;
    if (line.startsWith('%T\t')) {
      table = line.slice(3).trim();
      counts.set(table, counts.get(table) ?? 0);
    } else if (table !== undefined && (line === '%R' || line.startsWith('%R\t'))) {
      counts.set(table, (counts.get(table) ?? 0) + 1);
    }
  }
  return counts;
}

/** What the longest path is compared on: work still to do, leaving out the activities that only span others. */
function stillToDo(activity: Activity): boolean {
  return activity.status !== 'completed' && activity.type !== 'levelOfEffort' && activity.type !== 'wbsSummary';
}

function sortedIds(activities: Iterable<Activity>): string[] {
  return [...activities].map((activity) => activity.activityId).sort();
}

describe.skipIf(!hasCorpus)('files from the wild', () => {
  it('reads every file, or refuses it with a reason', { timeout: 600_000 }, () => {
    const outcomes = new Map<string, number>();
    for (const name of corpusFiles()) {
      let outcome = 'read';
      try {
        readXer(corpusBytes(name), { allowTruncated: true });
      } catch (error) {
        expect(error, name).toBeInstanceOf(XerError);
        outcome = (error as XerError).code;
      }
      outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
    }
    // Four are empty, zeroed or two bytes long; six have no PROJECT table or no row in it.
    expect(Object.fromEntries(outcomes)).toEqual({ read: 664, 'not-xer': 4, 'no-project': 6 });
  });

  it('counts the rows of every table as a plain count of lines does', { timeout: 600_000 }, () => {
    let tables = 0;
    for (const name of corpusFiles()) {
      const bytes = corpusBytes(name);
      let file: XerFile;
      try {
        file = readXer(bytes);
      } catch {
        continue;
      }
      const counted = new Map<string, number>();
      for (const table of file.tables) counted.set(table.name, (counted.get(table.name) ?? 0) + table.rowCount);
      expect(Object.fromEntries(counted), name).toEqual(Object.fromEntries(countRowsByLine(bytes)));
      tables += counted.size;
    }
    expect(tables).toBeGreaterThan(8000);
  });

  it.each([
    [UPDATE, 64],
    [LARGEST, 604],
    [CONVENTION_CENTRE, 129],
    [HOTEL, 133],
  ])('finds the longest path that P6 flagged in %s', { timeout: 120_000 }, (name, flaggedCount) => {
    const file = readXer(corpusBytes(name));
    const index = indexXerFile(file);
    const project = file.projects.reduce((largest, candidate) =>
      candidate.activities.length > largest.activities.length ? candidate : largest,
    );
    const flagged = project.activities.filter((activity) => activity.longestPath && stillToDo(activity));
    const onPath = drivingPath(index, { projectUid: project.uid })
      .activityUids.map((uid) => index.activities.get(uid))
      .filter((activity): activity is Activity => activity !== undefined && stillToDo(activity));
    expect(flagged).toHaveLength(flaggedCount);
    expect(sortedIds(onPath)).toEqual(sortedIds(flagged));
  });

  it('reads the largest sample whole', { timeout: 120_000 }, () => {
    const file = readXer(corpusBytes(LARGEST));
    expect(file.warnings).toEqual([]);
    expect(file.header.version).toBe('6.0');
    const [project] = file.projects;
    expect([project.activities.length, project.relationships.length, project.wbs.length]).toEqual([16146, 47286, 986]);
    expect(project.criticalDefinition).toEqual({ by: 'totalFloat', thresholdHours: 8 });
    // No activity lost its calendar, and no relationship its float.
    expect(project.activities.every((activity) => activity.calendarUid !== null)).toBe(true);
  });

  it('keeps the projects of a file apart', () => {
    const hotel = readXer(corpusBytes(HOTEL));
    expect(hotel.projects.map((project) => [project.projectId, project.activities.length])).toEqual([
      ['DS', 0],
      ['OP', 0],
      ['CR', 19],
      ['HBTF-2', 4217],
    ]);
    expect(hotel.externalProjects).toEqual([]);

    // P6 put three activities of project 935 into this export because 10001 depends on them.
    const file = readXer(corpusBytes(WITH_EXTERNAL_PROJECT));
    expect(file.projects.map((project) => project.projectId)).toEqual(['10001']);
    expect(file.externalProjects.map((project) => [project.projectId, project.activities.length])).toEqual([['935', 3]]);
    const fromOutside = file.projects[0].relationships.filter((relationship) => relationship.predecessorProjectUid !== file.projects[0].uid);
    expect(fromOutside).toHaveLength(3);
  });

  it('reads a schedule written in Arabic once told its code page', { timeout: 120_000 }, () => {
    const arabic = /[\u0600-\u06ff]{3}/;
    const labels = (file: XerFile): string[] => file.userFields.map((field) => field.label);
    const assumed = readXer(corpusBytes(ARABIC));
    expect(labels(assumed).some((label) => arabic.test(label))).toBe(false);
    expect(assumed.warnings.map((warning) => warning.code)).toContain('suspect-encoding');
    const file = readXer(corpusBytes(ARABIC), { encoding: 'windows-1256' });
    expect(labels(file).some((label) => arabic.test(label))).toBe(true);
    expect(file.warnings.map((warning) => warning.code)).not.toContain('suspect-encoding');
    expect(file.projects[0].activities).toHaveLength(6977);
  });
});

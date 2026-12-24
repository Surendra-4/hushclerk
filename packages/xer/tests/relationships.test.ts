import { describe, expect, it } from 'vitest';
import { drivingPath, indexXerFile, readXer } from '../src/index';
import type { XerFile } from '../src/index';
import { activityOf, fixtureBytes, projectOf, readFixture } from './support';

/**
 * The logic of DEPOT, with the lag of each relationship in hours:
 *
 *     A1000 -FS-> A1010 -FS-> A1020 -FS-> A1030 -FS+16-> A1040 -FS-> A1080 -FS-> A1090 -FS-> B1000 (ANNEX)
 *                    |                      |              '-SF+40-> A1070 -FS-> A1090
 *                    '-FS+80-> A1120        '-SS+8-> A1050 -FF+8-> A1060 -FS-> A1070
 *                                 '-------------FS-16------------------^
 *     A1000 -SS-> A1100 <-FF- A1090        S1000 (SUPPLY) -FS-> A1050
 */
const file = readFixture();
const index = indexXerFile(file);

/** [predecessor, successor, type, lag hours, lag days, free float hours, driving] of every relationship of a project. */
function relationshipsOf(source: XerFile, projectId: string): unknown[][] {
  const lookup = indexXerFile(source);
  return projectOf(source, projectId).relationships.map((relationship) => [
    lookup.activities.get(relationship.predecessorUid)?.activityId,
    lookup.activities.get(relationship.successorUid)?.activityId,
    relationship.type,
    relationship.lagHours,
    relationship.lagDays,
    relationship.freeFloatHours,
    relationship.driving,
  ]);
}

/**
 * Worked out by hand. Lag days are lag hours over the hours per day of the predecessor's
 * calendar. Free float is the working time on the successor's calendar from the start the
 * relationship implies to the successor's early start:
 *
 * - A1060 to A1070: released Thu 26 March 15:00, starts Mon 30 08:00. In between lie 2 h of
 *   Thursday, 8 h of Friday and the 4 h of the Saturday morning the calendar works: 14 h.
 * - A1070 to A1090: Mon 30 March 08:00 to Tue 7 April 16:00 is four days of 8 h, Good Friday
 *   off, Monday 8 h and Tuesday 7 h: 47 h.
 * - A1040 to A1070 (SF, 40 h on the 24-hour calendar): released Sunday 29 March 09:00, and the
 *   milestone falls on Monday 08:00 with no working time between, so it drives.
 * - A1120 to A1060 (a 16 h lead): released Mon 23 March 08:00, starts 15:00 that day: 6 h.
 * - S1000 to A1050: released at the data date, Mon 16 March 08:00; on the 10-hour calendar the
 *   start on Thu 19 at 17:00 is 9 + 10 + 10 + 9 = 38 h later.
 */
const DEPOT_RELATIONSHIPS = [
  ['A1000', 'A1010', 'FS', 0, 0, 0, true],
  ['A1010', 'A1020', 'FS', 0, 0, 0, true],
  ['A1020', 'A1030', 'FS', 0, 0, 0, true],
  ['A1030', 'A1040', 'FS', 16, 2, 0, true],
  ['A1030', 'A1050', 'SS', 8, 1, 0, true],
  // 8 h of the six-day calendar's 10-hour day.
  ['A1050', 'A1060', 'FF', 8, 0.8, 0, true],
  ['A1060', 'A1070', 'FS', 0, 0, 14, false],
  // 40 h of the 24-hour calendar's day.
  ['A1040', 'A1070', 'SF', 40, 40 / 24, 0, true],
  ['A1040', 'A1080', 'FS', 0, 0, 0, true],
  ['A1080', 'A1090', 'FS', 0, 0, 0, true],
  ['A1070', 'A1090', 'FS', 0, 0, 47, false],
  ['A1000', 'A1100', 'SS', 0, 0, 0, true],
  ['A1090', 'A1100', 'FF', 0, 0, 0, true],
  ['A1010', 'A1120', 'FS', 80, 10, 0, true],
  ['A1120', 'A1060', 'FS', -16, -2, 6, false],
  ['S1000', 'A1050', 'FS', 0, 0, 38, false],
];

/** B1030 to B1020: Tue 17 March 08:00 to Fri 10 April 16:00 on the six-day 10-hour calendar is 217 h. */
const ANNEX_RELATIONSHIPS = [
  ['A1090', 'B1000', 'FS', 0, 0, 0, true],
  ['B1000', 'B1010', 'FS', 0, 0, 0, true],
  ['B1010', 'B1020', 'FS', 0, 0, 0, true],
  ['B1030', 'B1020', 'FS', 0, 0, 217, false],
];

describe('relationships', () => {
  it('keeps a relationship with its successor\'s project and names the predecessor\'s', () => {
    const betweenProjects = projectOf(file, 'ANNEX').relationships[0];
    expect(betweenProjects).toMatchObject({ uid: 9016, predecessorUid: 510, successorUid: 601, predecessorProjectUid: 100 });
    const fromOutside = projectOf(file, 'DEPOT').relationships.find((relationship) => relationship.uid === 9021);
    expect(fromOutside?.predecessorProjectUid).toBe(300);
  });

  it('leaves out a relationship whose other activity is not in the file', () => {
    expect(projectOf(file, 'DEPOT').relationships.some((relationship) => relationship.uid === 9017)).toBe(false);
  });

  it('gives lag in days, free float and the driving flag from the dates P6 wrote', () => {
    expect(relationshipsOf(file, 'DEPOT')).toEqual(DEPOT_RELATIONSHIPS);
    expect(relationshipsOf(file, 'ANNEX')).toEqual(ANNEX_RELATIONSHIPS);
  });

  it('works the same figures out for itself when the file lacks P6\'s relationship dates', () => {
    // Files from before P6 8 and from other tools have no aref column: rename it away. Every
    // implied start then comes from the predecessor's dates, the lag and the lag calendar.
    const text = Buffer.from(fixtureBytes()).toString('latin1');
    expect(text).toContain('\taref\tarls');
    const older = readXer(new Uint8Array(Buffer.from(text.replace('\taref\tarls', '\txref\txrls'), 'latin1')));
    expect(relationshipsOf(older, 'DEPOT')).toEqual(DEPOT_RELATIONSHIPS);
    expect(relationshipsOf(older, 'ANNEX')).toEqual(ANNEX_RELATIONSHIPS);
  });

  it('indexes the relationships into and out of each activity, across projects', () => {
    const ids = (uids: number[]): (string | undefined)[] => uids.map((uid) => index.activities.get(uid)?.activityId);
    const end = activityOf(file, 'A1090');
    expect(ids((index.predecessors.get(end.uid) ?? []).map((relationship) => relationship.predecessorUid))).toEqual([
      'A1080',
      'A1070',
    ]);
    expect(ids((index.successors.get(end.uid) ?? []).map((relationship) => relationship.successorUid))).toEqual([
      'A1100',
      'B1000',
    ]);
    expect(index.projects.get(300)?.projectId).toBe('SUPPLY');
    expect(index.wbs.get(1011)?.code).toBe('DEPOT.CIV.FND');
  });
});

describe('the driving path', () => {
  const ids = (uids: number[]): (string | undefined)[] => uids.map((uid) => index.activities.get(uid)?.activityId);

  it('runs from the activities that finish at the project\'s Scheduled Finish back to work in progress', () => {
    const path = drivingPath(index, { projectUid: 100 });
    // A1080 finishes at the same moment as the closing milestone.
    expect(ids(path.targetUids)).toEqual(['A1080', 'A1090']);
    // The two completed activities that A1020 follows are not on it: nothing unfinished lies behind them.
    expect(ids(path.activityUids)).toEqual(['A1020', 'A1030', 'A1040', 'A1080', 'A1090']);
    expect([...path.relationshipUids].sort()).toEqual([9003, 9004, 9009, 9010]);
    // It is the longest path P6 itself flagged in the file.
    const flagged = projectOf(file, 'DEPOT').activities.filter((activity) => activity.longestPath);
    expect(ids(path.activityUids)).toEqual(flagged.map((activity) => activity.activityId));
  });

  it('follows a relationship into another project of the file', () => {
    const path = drivingPath(index, { projectUid: 200 });
    expect(ids(path.targetUids)).toEqual(['B1010', 'B1020']);
    expect(ids(path.activityUids)).toEqual(['A1020', 'A1030', 'A1040', 'A1080', 'A1090', 'B1000', 'B1010', 'B1020']);
    expect([...path.relationshipUids].sort()).toEqual([9003, 9004, 9009, 9010, 9016, 9018, 9019]);
  });

  it('leads to any chosen activity through the relationships that drive it', () => {
    // A1070 is driven by the start-to-finish link from A1040, not by A1060 with its 14 h of float.
    const toMilestone = drivingPath(index, { activityUid: activityOf(file, 'A1070').uid });
    expect(ids(toMilestone.activityUids)).toEqual(['A1020', 'A1030', 'A1040', 'A1070']);
    expect([...toMilestone.relationshipUids].sort()).toEqual([9003, 9004, 9008]);
    // A1060 is driven by the finish-to-finish link from A1050, itself driven start-to-start by A1030.
    const toRebar = drivingPath(index, { activityUid: activityOf(file, 'A1060').uid });
    expect(ids(toRebar.activityUids)).toEqual(['A1020', 'A1030', 'A1050', 'A1060']);
    expect([...toRebar.relationshipUids].sort()).toEqual([9003, 9005, 9006]);
  });

  it('is the activity alone when only finished work lies behind it', () => {
    // A1120 waits out the lag after A1010, which is complete.
    const path = drivingPath(index, { activityUid: activityOf(file, 'A1120').uid });
    expect(ids(path.activityUids)).toEqual(['A1120']);
    expect(path.relationshipUids).toEqual([]);
  });

  it('is empty for a project with nothing left to do, and for an activity that is not there', () => {
    expect(drivingPath(index, { projectUid: 300 })).toEqual({ targetUids: [], activityUids: [], relationshipUids: [] });
    expect(drivingPath(index, { activityUid: 123456 })).toEqual({ targetUids: [], activityUids: [], relationshipUids: [] });
  });
});

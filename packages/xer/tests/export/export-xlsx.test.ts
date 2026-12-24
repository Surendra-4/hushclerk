import { beforeAll, describe, expect, it } from 'vitest';
import { compareSchedules, exportXlsx, indexXerFile } from '../../src/index';
import type { XerFile } from '../../src/index';
import { towerUpdate1, towerUpdate2 } from '../compare/support/tower-schedule';
import { readDraft, rowWhere } from '../compare/support/xer-draft';
import { hasOpenpyxl, openpyxlSheets, saveScratch, type OracleCell, type OracleSheet } from './support/oracles';

function values(rows: OracleCell[][]): OracleCell['value'][][] {
  return rows.map((row) => row.map((cell) => cell.value));
}

/** A model date as openpyxl prints the cell that holds it. */
function iso(date: Date | null): string | null {
  return date === null ? null : date.toISOString().slice(0, 19);
}

function sheetNamed(sheets: OracleSheet[], name: string): OracleCell[][] {
  const sheet = sheets.find((candidate) => candidate.name === name);
  if (sheet === undefined) throw new Error(`The workbook has no sheet ${name}`);
  return sheet.rows;
}

/** For each column of a sheet, the types and number formats of its cells that hold a value, header aside. */
function columnTypes(rows: OracleCell[][]): string[] {
  return rows[0].map((_, column) => {
    const kinds = new Set<string>();
    for (const row of rows.slice(1)) {
      const cell = row[column];
      if (cell.value !== null) kinds.add(cell.type === 'd' ? `d ${cell.format}` : cell.type);
    }
    return [...kinds].sort().join('|');
  });
}

describe.skipIf(!hasOpenpyxl)('exportXlsx, read back with openpyxl', () => {
  let file: XerFile;
  let sheets: OracleSheet[];

  beforeAll(async () => {
    const draft = towerUpdate2();
    // An Activity ID of digits and a name that starts like a formula must both stay text.
    draft.tables.TASK.push({
      ...rowWhere(draft, 'TASK', 'task_code', 'A1080'),
      task_id: 7090,
      task_code: '1090',
      task_name: '=SUM(A1:A2)',
    });
    file = readDraft(draft);
    sheets = openpyxlSheets(await saveScratch('tower.xlsx', await exportXlsx(file)));
  });

  it('writes the activities, the relationships and the WBS', () => {
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Activities', 'Relationships', 'WBS']);
  });

  it('lists the activities in WBS order under the columns a planner expects', () => {
    const rows = sheetNamed(sheets, 'Activities');
    expect(values(rows)[0]).toEqual([
      'Activity ID',
      'Activity Name',
      'WBS',
      'WBS Name',
      'Activity Type',
      'Status',
      'Calendar',
      'Original Duration (days)',
      'Remaining Duration (days)',
      'Start',
      'Finish',
      'Actual Start',
      'Actual Finish',
      'Early Start',
      'Early Finish',
      'Late Start',
      'Late Finish',
      'Total Float (days)',
      'Free Float (days)',
      'Activity % Complete',
      'Critical',
      'Primary Constraint',
      'Primary Constraint Date',
      'Secondary Constraint',
      'Secondary Constraint Date',
    ]);
    expect(rows.slice(1).map((row) => row[0].value)).toEqual([
      'A1000',
      'A1010',
      'A1020',
      '1090',
      'A1080',
      'A1030',
      'A1040',
      'A1050',
      'A1060',
    ]);
  });

  it('writes a completed activity with its actual dates and without float', () => {
    expect(values(sheetNamed(sheets, 'Activities'))[3]).toEqual([
      'A1020',
      'Foundations',
      'TOWER-U2.SUB',
      'Substructure',
      'Task Dependent',
      'Completed',
      'Standard 5 Day',
      25,
      0,
      '2026-02-02T08:00:00',
      '2026-03-17T17:00:00',
      '2026-02-02T08:00:00',
      '2026-03-17T17:00:00',
      '2026-03-30T08:00:00',
      '2026-03-30T08:00:00',
      null,
      null,
      null,
      null,
      100,
      false,
      null,
      null,
      null,
      null,
    ]);
  });

  it('writes durations in days of the activity calendar, and a constraint with its date', () => {
    const rows = values(sheetNamed(sheets, 'Activities'));
    // 80 hours on the 7 Day calendar, whose day is 10 hours.
    expect(rows[7].slice(0, 11)).toEqual([
      'A1040',
      'Slab level 1',
      'TOWER-U2.SUP.L1',
      'Level 1',
      'Task Dependent',
      'Not Started',
      '7 Day',
      8,
      8,
      '2026-04-14T08:00:00',
      '2026-04-27T17:00:00',
    ]);
    expect(rows[9].slice(17)).toEqual([0, 0, 0, true, 'Finish On or Before', '2026-05-15T17:00:00', null, null]);
  });

  it('writes every activity as the model has it', () => {
    const index = indexXerFile(file);
    const byId = new Map(file.projects[0].activities.map((activity) => [activity.activityId, activity]));
    const rows = values(sheetNamed(sheets, 'Activities')).slice(1);
    expect(rows).toHaveLength(byId.size);
    for (const row of rows) {
      const activity = byId.get(String(row[0]));
      if (activity === undefined) throw new Error(`No activity ${row[0]} in the model`);
      expect(row.slice(6, 21)).toEqual([
        activity.calendarUid === null ? null : (index.calendars.get(activity.calendarUid)?.name ?? null),
        activity.originalDurationDays,
        activity.remainingDurationDays,
        iso(activity.start),
        iso(activity.finish),
        iso(activity.actualStart),
        iso(activity.actualFinish),
        iso(activity.earlyStart),
        iso(activity.earlyFinish),
        iso(activity.lateStart),
        iso(activity.lateFinish),
        activity.totalFloatDays,
        activity.freeFloatDays,
        activity.percentComplete,
        activity.critical,
      ]);
    }
  });

  it('writes text as text, days as numbers, dates as dates and critical as a boolean', () => {
    const text = 's';
    const date = 'd yyyy-mm-dd';
    expect(columnTypes(sheetNamed(sheets, 'Activities'))).toEqual([
      text,
      text,
      text,
      text,
      text,
      text,
      text,
      'n',
      'n',
      date,
      date,
      date,
      date,
      date,
      date,
      date,
      date,
      'n',
      'n',
      'n',
      'b',
      text,
      date,
      '',
      '',
    ]);
    const added = sheetNamed(sheets, 'Activities')[4];
    expect(added.slice(0, 2)).toEqual([
      { value: '1090', type: 's', format: 'General' },
      { value: '=SUM(A1:A2)', type: 's', format: 'General' },
    ]);
  });

  it('lists each relationship by predecessor and successor with its lag in days', () => {
    const rows = sheetNamed(sheets, 'Relationships');
    const index = indexXerFile(file);
    const driving = (predecessorId: string, successorId: string): boolean => {
      const relationship = file.projects[0].relationships.find(
        (candidate) =>
          index.activities.get(candidate.predecessorUid)?.activityId === predecessorId &&
          index.activities.get(candidate.successorUid)?.activityId === successorId,
      );
      if (relationship === undefined) throw new Error(`No relationship ${predecessorId} to ${successorId}`);
      return relationship.driving;
    };
    expect(values(rows)).toEqual([
      [
        'Predecessor ID',
        'Predecessor Name',
        'Predecessor Project',
        'Successor ID',
        'Successor Name',
        'Relationship Type',
        'Lag (days)',
        'Driving',
      ],
      ['A1000', 'Notice to proceed', null, 'A1010', 'Excavation', 'FS', 0, driving('A1000', 'A1010')],
      ['A1010', 'Excavation', null, 'A1020', 'Foundations', 'FS', 0, driving('A1010', 'A1020')],
      ['A1020', 'Foundations', null, 'A1030', 'Columns level 1', 'FS', 0, driving('A1020', 'A1030')],
      ['A1030', 'Columns level 1', null, 'A1040', 'Slab level 1', 'FS', 0, driving('A1030', 'A1040')],
      ['A1030', 'Columns level 1', null, 'A1050', 'MEP rough-in level 1', 'SS', 3, driving('A1030', 'A1050')],
      ['A1030', 'Columns level 1', null, 'A1080', 'Facade mock-up', 'FS', 0, driving('A1030', 'A1080')],
      ['A1050', 'MEP rough-in level 1', null, 'A1060', 'Level 1 inspection and sign-off', 'FS', 0, driving('A1050', 'A1060')],
    ]);
    expect(columnTypes(rows)).toEqual(['s', 's', '', 's', 's', 's', 'n', 'b']);
  });

  it('lists the WBS in tree order with the activities and dates rolled up', () => {
    const rows = sheetNamed(sheets, 'WBS');
    expect(values(rows)).toEqual([
      ['WBS', 'WBS Name', 'Level', 'Parent WBS', 'Activities', 'Start', 'Finish'],
      ['TOWER-U2', 'Tower Project', 0, null, 9, '2026-01-05T08:00:00', '2026-04-27T17:00:00'],
      ['TOWER-U2.SUB', 'Substructure', 1, 'TOWER-U2', 2, '2026-01-05T08:00:00', '2026-03-17T17:00:00'],
      ['TOWER-U2.SUP', 'Superstructure', 1, 'TOWER-U2', 6, '2026-03-30T08:00:00', '2026-04-27T17:00:00'],
      ['TOWER-U2.SUP.L1', 'Level 1', 2, 'TOWER-U2.SUP', 4, '2026-03-30T08:00:00', '2026-04-27T17:00:00'],
    ]);
    expect(columnTypes(rows)).toEqual(['s', 's', 'n', 's', 'n', 'd yyyy-mm-dd', 'd yyyy-mm-dd']);
  });
});

describe.skipIf(!hasOpenpyxl)('exportXlsx with a comparison, read back with openpyxl', () => {
  let sheets: OracleSheet[];

  beforeAll(async () => {
    const later = readDraft(towerUpdate2());
    const comparison = compareSchedules(readDraft(towerUpdate1()), later);
    sheets = openpyxlSheets(await saveScratch('tower-compared.xlsx', await exportXlsx(later, { comparison })));
  });

  it('adds the comparison after the sheets of the schedule', () => {
    expect(sheets.map((sheet) => sheet.name)).toEqual([
      'Activities',
      'Relationships',
      'WBS',
      'Comparison',
      'Activity Changes',
      'Logic Changes',
    ]);
  });

  it('summarises the project in both versions and counts each kind of change', () => {
    expect(values(sheetNamed(sheets, 'Comparison'))).toEqual([
      ['Item', 'Earlier', 'Later', 'Change'],
      ['Project ID', 'TOWER-U1', 'TOWER-U2', null],
      ['Project Name', 'Tower Project', 'Tower Project', null],
      ['Data Date', '2026-03-02T08:00:00', '2026-03-30T08:00:00', null],
      ['Data Date Moved (calendar days)', null, null, 28],
      ['Data Date Moved (working days)', null, null, 20],
      ['Finish', '2026-04-13T17:00:00', '2026-04-27T17:00:00', null],
      ['Finish Slip (calendar days)', null, null, 14],
      ['Finish Slip (working days)', null, null, 10],
      ['Activities', 8, 8, 0],
      ['Not Started', 4, 5, 1],
      ['In Progress', 2, 0, -2],
      ['Completed', 2, 3, 1],
      ['Critical', 4, 4, 0],
      ['Relationships', 9, 7, -2],
      ['Activities Added', null, null, 1],
      ['Activities Deleted', null, null, 1],
      ['Activities Changed', null, null, 5],
      ['Activities Unchanged', null, null, 2],
      ['Start Changed', null, null, 4],
      ['Finish Changed', null, null, 5],
      ['Original Duration Changed', null, null, 2],
      ['Remaining Duration Changed', null, null, 3],
      ['Total Float Changed', null, null, 3],
      ['Activity % Complete Changed', null, null, 1],
      ['Status Changed', null, null, 1],
      ['Calendar Changed', null, null, 1],
      ['Primary Constraint Changed', null, null, 1],
      ['Secondary Constraint Changed', null, null, 0],
      ['Activity Name Changed', null, null, 1],
      ['WBS Changed', null, null, 1],
      ['Activity Type Changed', null, null, 1],
      ['Critical Changed', null, null, 2],
      ['Became Critical', null, null, 1],
      ['No Longer Critical', null, null, 1],
      ['Finish Later', null, null, 5],
      ['Finish Earlier', null, null, 0],
      ['Relationships Added', null, null, 1],
      ['Relationships Removed', null, null, 3],
      ['Relationships Changed', null, null, 2],
    ]);
  });

  it('lists the changed activities by finish slip, then the added and deleted ones', () => {
    const rows = values(sheetNamed(sheets, 'Activity Changes'));
    expect(rows.slice(1).map((row) => row.slice(0, 4))).toEqual([
      ['A1030', 'Columns level 1', 'Changed', 'Start, Finish, Total Float'],
      [
        'A1050',
        'MEP rough-in level 1',
        'Changed',
        'Start, Finish, Original Duration, Remaining Duration, Total Float, WBS, Critical',
      ],
      ['A1040', 'Slab level 1', 'Changed', 'Start, Finish, Original Duration, Remaining Duration, Calendar'],
      [
        'A1060',
        'Level 1 inspection and sign-off',
        'Changed',
        'Start, Finish, Primary Constraint, Activity Name, Activity Type',
      ],
      ['A1020', 'Foundations', 'Changed', 'Finish, Remaining Duration, Total Float, Activity % Complete, Status, Critical'],
      ['A1080', 'Facade mock-up', 'Added', null],
      ['A1070', 'Site management', 'Deleted', null],
    ]);
  });

  it('fills in both versions of each field that differs, with the slips, and leaves the rest empty', () => {
    const rows = values(sheetNamed(sheets, 'Activity Changes'));
    const header = rows[0];
    const filled = (row: OracleCell['value'][]): Record<string, OracleCell['value']> =>
      Object.fromEntries(row.map((value, column) => [String(header[column]), value]).filter(([, value]) => value !== null));

    expect(filled(rows[1])).toEqual({
      'Activity ID': 'A1030',
      'Activity Name': 'Columns level 1',
      Change: 'Changed',
      'What Changed': 'Start, Finish, Total Float',
      'Earlier Start': '2026-03-16T08:00:00',
      'Later Start': '2026-03-30T08:00:00',
      'Start Slip (calendar days)': 14,
      'Start Slip (working days)': 10,
      'Earlier Finish': '2026-03-27T17:00:00',
      'Later Finish': '2026-04-13T17:00:00',
      'Finish Slip (calendar days)': 17,
      'Finish Slip (working days)': 10,
      'Earlier Total Float (days)': 0,
      'Later Total Float (days)': -10,
    });
    expect(filled(rows[4])).toMatchObject({
      'Activity ID': 'A1060',
      'Later Primary Constraint': 'Finish On or Before 2026-05-15 17:00',
      'Earlier Activity Name': 'Level 1 inspection',
      'Earlier Activity Type': 'Finish Milestone',
      'Later Activity Type': 'Start Milestone',
    });
    expect(filled(rows[5])).toEqual({
      'Activity ID': 'A1020',
      'Activity Name': 'Foundations',
      Change: 'Changed',
      'What Changed': 'Finish, Remaining Duration, Total Float, Activity % Complete, Status, Critical',
      'Earlier Finish': '2026-03-13T17:00:00',
      'Later Finish': '2026-03-17T17:00:00',
      'Finish Slip (calendar days)': 4,
      'Finish Slip (working days)': 2,
      'Earlier Remaining Duration (days)': 10,
      'Later Remaining Duration (days)': 0,
      'Earlier Total Float (days)': 0,
      'Earlier Activity % Complete': 60,
      'Later Activity % Complete': 100,
      'Earlier Status': 'In Progress',
      'Later Status': 'Completed',
      'Earlier Critical': true,
      'Later Critical': false,
    });
    expect(filled(rows[6])).toEqual({
      'Activity ID': 'A1080',
      'Activity Name': 'Facade mock-up',
      Change: 'Added',
      'Later Start': '2026-04-14T08:00:00',
      'Later Finish': '2026-04-20T17:00:00',
    });
    expect(filled(rows[7])).toEqual({
      'Activity ID': 'A1070',
      'Activity Name': 'Site management',
      Change: 'Deleted',
      'Earlier Start': '2026-01-05T08:00:00',
      'Earlier Finish': '2026-04-13T17:00:00',
    });
  });

  it('lists the logic changes by the Activity IDs of both ends', () => {
    expect(values(sheetNamed(sheets, 'Logic Changes'))).toEqual([
      [
        'Change',
        'Predecessor ID',
        'Predecessor Project',
        'Successor ID',
        'Earlier Type',
        'Later Type',
        'Earlier Lag (days)',
        'Later Lag (days)',
      ],
      ['Changed', 'A1030', null, 'A1050', 'SS', 'SS', 2, 3],
      ['Changed', 'A1050', null, 'A1060', 'FF', 'FS', 0, 0],
      ['Added', 'A1030', null, 'A1080', null, 'FS', null, 0],
      ['Removed', 'A1000', null, 'A1070', 'SS', null, 0, null],
      ['Removed', 'A1040', null, 'A1060', 'FS', null, 0, null],
      ['Removed', 'A1060', null, 'A1070', 'FF', null, 0, null],
    ]);
  });
});

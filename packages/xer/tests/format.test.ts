import { describe, expect, it } from 'vitest';
import { XER_ENCODINGS, XerError, buildOutline, readXer } from '../src/index';
import type { XerErrorCode, XerFile } from '../src/index';
import { HEADER, at, fixtureBytes, xerBytes, xerText } from './support';

const PROJECT = [
  ['%T', 'PROJECT'],
  ['%F', 'proj_id', 'proj_short_name', 'last_recalc_date'],
  ['%R', '1', 'P1', '2026-01-05 08:00'],
];

/** The lines of a file with one project and the given TASK field names and rows. */
function taskLines(fields: string[], rows: string[][]): string[][] {
  return [HEADER, ...PROJECT, ['%T', 'TASK'], ['%F', ...fields], ...rows.map((row) => ['%R', ...row]), ['%E']];
}

function withTasks(fields: string[], rows: string[][], lineBreak?: string): Uint8Array {
  return xerBytes(taskLines(fields, rows), lineBreak);
}

function expectError(read: () => unknown, code: XerErrorCode): XerError {
  let thrown: unknown;
  try {
    read();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(XerError);
  expect(thrown).toMatchObject({ name: 'XerError', code });
  return thrown as XerError;
}

function codes(file: XerFile): unknown[][] {
  return file.warnings.map(({ code, table, count }) => [code, table, count]);
}

describe('files that cannot be read', () => {
  it.each([
    ['an empty file', new Uint8Array(0)],
    ['plain text', new TextEncoder().encode('Activity ID,Activity Name\r\nA1000,Mobilise\r\n')],
    ['a zip archive', Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00])],
    ['a file of zero bytes', new Uint8Array(4096)],
  ])('rejects %s as not an XER file', (_, bytes) => {
    expectError(() => readXer(bytes), 'not-xer');
  });

  it('names a P6 XML export for what it is', () => {
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<APIBusinessObjects xmlns="http://xmlns.oracle.com/Primavera/P6/V23.12/API/BusinessObjects">';
    const error = expectError(() => readXer(new TextEncoder().encode(xml)), 'p6-xml');
    expect(error.message).toContain('P6 XML');
  });

  it('refuses a file that stops before its end marker, and says where', () => {
    const complete = fixtureBytes();
    // Cut in the middle of the relationship table.
    const cut = complete.subarray(0, Buffer.from(complete).indexOf('9010\t510'));
    const error = expectError(() => readXer(cut), 'truncated');
    expect(error.message).toBe('The file is incomplete: it stops before its end marker, in or after table TASKPRED.');
  });

  it('refuses a valid export that has no project in it', () => {
    const bytes = xerBytes([HEADER, ['%T', 'RSRC'], ['%F', 'rsrc_id', 'rsrc_name'], ['%R', '1', 'Crane'], ['%E']]);
    expectError(() => readXer(bytes), 'no-project');
  });
});

describe('a truncated file read anyway', () => {
  const complete = fixtureBytes();
  const cut = complete.subarray(0, Buffer.from(complete).indexOf('9010\t510') + 10);
  const file = readXer(cut, { allowTruncated: true });

  it('is read as far as it goes, with a warning', () => {
    expect(codes(file)).toContainEqual(['truncated', 'TASKPRED', 1]);
    expect(file.projects.map((project) => project.activities.length)).toEqual([13, 4]);
  });

  it('drops the row the cut went through', () => {
    // Nine relationship rows are whole; the tenth lost its end, and with it perhaps the last
    // digits of a number.
    expect(file.tables.at(-1)).toMatchObject({ name: 'TASKPRED', rowCount: 9 });
    expect(file.projects[0].relationships.map((relationship) => relationship.uid)).toEqual([
      9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008, 9009,
    ]);
  });

  it('treats a tail of zero bytes, as a failed copy leaves, like a cut', () => {
    const padded = new Uint8Array(cut.length + 4096);
    padded.set(cut);
    expectError(() => readXer(padded), 'truncated');
    expect(readXer(padded, { allowTruncated: true }).tables.at(-1)).toMatchObject({ name: 'TASKPRED', rowCount: 9 });
  });
});

describe('tolerance', () => {
  it('reads a file with nothing but a project and its activities', () => {
    const file = readXer(withTasks(['task_id', 'proj_id', 'task_code', 'task_name'], [['7', '1', 'A10', 'Mobilise']]));
    expect(file.projects).toHaveLength(1);
    expect(file.warnings).toEqual([]);
    expect(file.calendars).toEqual([]);
    const [project] = file.projects;
    // No WBS to take a name from, no schedule options.
    expect(project).toMatchObject({ projectId: 'P1', name: 'P1', scheduleOptions: null, wbs: [], relationships: [] });
    expect(project.activities[0]).toMatchObject({
      uid: 7,
      activityId: 'A10',
      name: 'Mobilise',
      type: 'task',
      status: 'notStarted',
      start: null,
      finish: null,
      wbsUid: null,
      calendarUid: null,
      originalDurationHours: 0,
      totalFloatHours: null,
      percentComplete: 0,
      critical: false,
    });
    expect(buildOutline(project)).toEqual({ rows: [{ kind: 'activity', level: 0, activityIndex: 0 }], start: null, finish: null });
  });

  it('finds fields by name whatever their order or letter case, and ignores the ones it does not know', () => {
    const file = readXer(
      withTasks(['FUTURE_FIELD', 'Task_Name', 'TASK_CODE', 'proj_id', 'task_id'], [['?', 'Mobilise', 'A10', '1', '7']]),
    );
    expect(file.projects[0].activities[0]).toMatchObject({ uid: 7, activityId: 'A10', name: 'Mobilise' });
  });

  it('reads a row with too few values as far as it goes, and one with too many up to its fields', () => {
    const file = readXer(
      withTasks(
        ['task_id', 'proj_id', 'task_code', 'task_name'],
        [
          ['7', '1', 'A10'],
          ['8', '1', 'A20', 'Excavate', 'surplus', 'more surplus'],
        ],
      ),
    );
    expect(file.projects[0].activities.map((activity) => [activity.activityId, activity.name])).toEqual([
      ['A10', ''],
      ['A20', 'Excavate'],
    ]);
    expect(codes(file)).toEqual([['ragged-rows', 'TASK', 2]]);
  });

  it.each([
    ['line feeds alone', '\n'],
    ['carriage returns alone', '\r'],
  ])('reads a file whose lines end with %s', (_, lineBreak) => {
    const file = readXer(withTasks(['task_id', 'proj_id', 'task_code'], [['7', '1', 'A10'], ['8', '1', 'A20']], lineBreak));
    expect(file.projects[0].activities.map((activity) => activity.activityId)).toEqual(['A10', 'A20']);
    expect(file.warnings).toEqual([]);
  });

  it('keeps a line break inside a value as part of the value', () => {
    const file = readXer(
      withTasks(
        ['task_id', 'proj_id', 'task_name', 'task_code'],
        [
          ['7', '1', 'Install switchgear\r\n(second line)\r\n\r\n% not a tag', 'A10'],
          ['8', '1', 'Excavate', 'A20'],
        ],
      ),
    );
    expect(file.projects[0].activities.map((activity) => [activity.activityId, activity.name])).toEqual([
      ['A10', 'Install switchgear\r\n(second line)\r\n\r\n% not a tag'],
      ['A20', 'Excavate'],
    ]);
    expect(file.warnings).toEqual([]);
  });

  it('stops at the end marker and skips blank lines and tags it does not know', () => {
    const bytes = xerBytes([
      HEADER,
      [''],
      ['%V', '17.7.0'],
      ...PROJECT,
      [''],
      ['%E'],
      ['%T', 'TASK'],
      ['%F', 'task_id', 'proj_id'],
      ['%R', '7', '1'],
    ]);
    const file = readXer(bytes);
    expect(file.tables.map((table) => table.name)).toEqual(['PROJECT']);
    expect(file.projects[0].activities).toEqual([]);
  });

  it('reads numbers with a decimal comma and dates with or without a time', () => {
    const file = readXer(
      withTasks(
        ['task_id', 'proj_id', 'target_drtn_hr_cnt', 'total_float_hr_cnt', 'early_start_date', 'early_end_date', 'act_start_date'],
        [
          ['7', '1', '7,5', '-2195.6', '2026-01-05', '2026-01-05 16:30:45', '2026-01-05T08:00'],
          ['8', '1', ' 12 ', '1e2', '05/01/2026', '2026-02-30 08:00', '2026-13-01 08:00'],
        ],
      ),
    );
    const [first, second] = file.projects[0].activities;
    expect(first).toMatchObject({
      originalDurationHours: 7.5,
      totalFloatHours: -2195.6,
      earlyStart: at('2026-01-05 00:00'),
      earlyFinish: new Date('2026-01-05T16:30:45Z'),
      actualStart: at('2026-01-05 08:00'),
    });
    // A date in another notation, the 30th of February and month 13 are not dates.
    expect(second).toMatchObject({ originalDurationHours: 12, totalFloatHours: 100, earlyStart: null, earlyFinish: null, actualStart: null });
    expect(codes(file)).toEqual([['unreadable-values', 'TASK', 3]]);
  });

  it('falls back when a code is not one of P6\'s, and infers a missing status from the actual dates', () => {
    const file = readXer(
      withTasks(
        ['task_id', 'proj_id', 'task_type', 'status_code', 'act_start_date', 'act_end_date', 'cstr_type', 'cstr_date'],
        [
          ['7', '1', 'tt_finmile', '', '2026-01-05 08:00', '2026-01-06 17:00', 'CS_SNET', '2026-01-05 08:00'],
          ['8', '1', 'TT_Hammock', '', '2026-01-05 08:00', '', '', ''],
          ['9', '1', '', '', '', '', '', ''],
        ],
      ),
    );
    expect(file.projects[0].activities.map((activity) => [activity.type, activity.status, activity.primaryConstraint])).toEqual([
      ['finishMilestone', 'completed', null],
      ['task', 'inProgress', null],
      ['task', 'notStarted', null],
    ]);
    expect(codes(file)).toEqual([['unreadable-values', 'TASK', 2]]);
  });

  it('keeps the first of two rows with the same id', () => {
    const file = readXer(withTasks(['task_id', 'proj_id', 'task_code'], [['7', '1', 'A10'], ['7', '1', 'A10 again'], ['', '1', 'no id']]));
    expect(file.projects[0].activities.map((activity) => activity.activityId)).toEqual(['A10']);
    expect(codes(file)).toEqual([['bad-rows', 'TASK', 2]]);
  });

  it('leaves out activities of a project the file does not have', () => {
    const file = readXer(withTasks(['task_id', 'proj_id', 'task_code'], [['7', '1', 'A10'], ['8', '99', 'B10']]));
    expect(file.projects[0].activities.map((activity) => activity.activityId)).toEqual(['A10']);
    expect(codes(file)).toEqual([['orphan-rows', 'TASK', 1]]);
  });

  it('accepts row keys that are text, as other tools write them, and ties them up all the same', () => {
    const bytes = xerBytes([
      HEADER,
      ['%T', 'PROJECT'],
      ['%F', 'proj_id', 'proj_short_name'],
      ['%R', 'PROJ-1', 'P1'],
      ['%T', 'CALENDAR'],
      ['%F', 'clndr_id', 'clndr_name', 'day_hr_cnt', 'week_hr_cnt'],
      ['%R', 'CAL-7', 'Seven day', '10', '70'],
      ['%T', 'PROJWBS'],
      ['%F', 'wbs_id', 'proj_id', 'parent_wbs_id', 'wbs_short_name', 'wbs_name'],
      ['%R', 'W1', 'PROJ-1', '', 'P1', 'Sample project'],
      ['%R', 'W2', 'PROJ-1', 'W1', 'CIV', 'Civil'],
      ['%T', 'TASK'],
      ['%F', 'task_id', 'proj_id', 'wbs_id', 'clndr_id', 'task_code', 'target_drtn_hr_cnt'],
      ['%R', 'T1', 'PROJ-1', 'W2', 'CAL-7', 'A10', '40'],
      ['%R', 'T2', 'PROJ-1', 'W2', 'CAL-7', 'A20', '20'],
      ['%T', 'TASKPRED'],
      ['%F', 'task_id', 'pred_task_id', 'pred_type', 'lag_hr_cnt'],
      ['%R', 'T2', 'T1', 'FS', '10'],
      ['%E'],
    ]);
    const file = readXer(bytes);
    const [project] = file.projects;
    expect(project.name).toBe('Sample project');
    expect(project.wbs.map((node) => [node.code, node.level])).toEqual([
      ['P1', 0],
      ['P1.CIV', 1],
    ]);
    const [first, second] = project.activities;
    // Text keys become negative uids, which P6's own keys never are.
    expect(first.uid).toBeLessThan(0);
    expect(first.wbsUid).toBe(project.wbs[1].uid);
    expect(first.calendarUid).toBe(file.calendars[0].uid);
    expect([first.originalDurationDays, second.originalDurationDays]).toEqual([4, 2]);
    expect(project.relationships).toHaveLength(1);
    expect(project.relationships[0]).toMatchObject({ predecessorUid: first.uid, successorUid: second.uid, type: 'FS', lagHours: 10, lagDays: 1 });
  });

  it('assumes a standard week for a calendar whose working time it cannot read', () => {
    const calendars = [
      ['%T', 'CALENDAR'],
      ['%F', 'clndr_id', 'clndr_name', 'day_hr_cnt', 'week_hr_cnt', 'clndr_data'],
      ['%R', '1', 'No data', '8', '40', ''],
      ['%R', '2', 'Broken data', '10', '70', '(0||CalendarData()((0||DaysOfWeek()('],
      ['%R', '3', 'Nothing at all', '', '', ''],
    ];
    const file = readXer(xerBytes([HEADER, ...PROJECT, ...calendars, ['%E']]));
    const days = (calendar: XerFile['calendars'][number]): number[] => calendar.week.map((periods) => periods.length);
    expect(file.calendars.map((calendar) => [calendar.hoursPerDay, days(calendar), calendar.week[1]])).toEqual([
      [8, [0, 1, 1, 1, 1, 1, 0], [{ start: 480, finish: 960 }]],
      [10, [1, 1, 1, 1, 1, 1, 1], [{ start: 480, finish: 1080 }]],
      [8, [0, 1, 1, 1, 1, 1, 0], [{ start: 480, finish: 960 }]],
    ]);
    expect(codes(file)).toEqual([['unreadable-calendars', null, 3]]);
  });
});

describe('text encoding', () => {
  const NAME_FIELDS = ['task_id', 'proj_id', 'task_name'];
  const nameOf = (file: XerFile): string => file.projects[0].activities[0].name;
  /** "Béton" in Windows-1252, and "Бетон" in Windows-1251. */
  const WESTERN = withTasks(NAME_FIELDS, [['7', '1', 'B\xe9ton']]);
  const CYRILLIC = withTasks(NAME_FIELDS, [['7', '1', '\xc1\xe5\xf2\xee\xed']]);

  it('reads Windows-1252 unless told otherwise', () => {
    const file = readXer(WESTERN);
    expect([file.encoding, nameOf(file)]).toEqual(['windows-1252', 'Béton']);
    expect(file.warnings).toEqual([]);
  });

  it('warns when the text does not look like Windows-1252 at all', () => {
    // Without help a Cyrillic name comes out as a row of accented Latin letters.
    const file = readXer(CYRILLIC);
    expect(nameOf(file)).toBe('Áåòîí');
    expect(codes(file)).toEqual([['suspect-encoding', null, 1]]);
  });

  it('reads the code page the caller names', () => {
    const file = readXer(CYRILLIC, { encoding: 'windows-1251' });
    expect([file.encoding, nameOf(file)]).toEqual(['windows-1251', 'Бетон']);
    expect(file.warnings).toEqual([]);
  });

  it('offers every encoding it accepts, and can decode with each', () => {
    expect(XER_ENCODINGS.map((choice) => choice.encoding)).toContain('windows-1256');
    for (const { encoding } of XER_ENCODINGS) {
      expect(readXer(withTasks(NAME_FIELDS, [['7', '1', 'Mobilise']]), { encoding }).encoding).toBe(encoding);
    }
  });

  it('recognises UTF-8 by its byte-order mark or by its multi-byte characters', () => {
    const utf8 = new TextEncoder().encode(xerText(taskLines(NAME_FIELDS, [['7', '1', 'Béton — 混凝土']])));
    const file = readXer(utf8);
    expect([file.encoding, nameOf(file)]).toEqual(['utf-8', 'Béton — 混凝土']);

    const plain = withTasks(NAME_FIELDS, [['7', '1', 'Concrete']]);
    const marked = new Uint8Array(plain.length + 3);
    marked.set([0xef, 0xbb, 0xbf]);
    marked.set(plain, 3);
    expect(readXer(marked).encoding).toBe('utf-8');
    expect(readXer(plain).encoding).toBe('windows-1252');
  });
});

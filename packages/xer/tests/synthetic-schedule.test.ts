import { describe, expect, it } from 'vitest';
import type { Activity, XerFile } from '../src/index';
import { activityOf, at, projectOf, readFixture } from './support';

const file = readFixture();
const depot = projectOf(file, 'DEPOT');
const annex = projectOf(file, 'ANNEX');

/** The columns of an activity that the tests below compare in bulk. */
function row(activity: Activity): unknown[] {
  return [activity.activityId, activity.type, activity.status, activity.start, activity.finish];
}

describe('the file as a whole', () => {
  it('reads the header line', () => {
    expect(file.header).toEqual({
      version: '23.12',
      exportDate: new Date('2026-03-16T00:00:00Z'),
      userName: 'jdupont',
      userFullName: 'José Dupont',
      database: 'dbxDatabaseNoName',
      currency: 'EUR',
    });
  });

  it('takes text without a byte-order mark or UTF-8 sequences to be Windows-1252', () => {
    expect(file.encoding).toBe('windows-1252');
    // En dash (0x96), oe ligature (0x9C) and superscript three (0xB3) differ from Latin-1 or lie outside it.
    expect(depot.name).toBe('Dépôt de Saint-Élie – phase 1');
    expect(file.resources.map((resource) => resource.name)).toEqual([
      "Main-d'œuvre",
      'Coffreurs',
      'Pompe 50 m³/h',
      'Béton C30/37',
    ]);
  });

  it('lists every table with its row count, known to the reader or not', () => {
    expect(file.tables.map((table) => [table.name, table.rowCount])).toEqual([
      ['CURRTYPE', 1],
      ['MEMOTYPE', 2],
      ['UDFTYPE', 9],
      ['UMEASURE', 1],
      ['ROLES', 1],
      ['PROJECT', 3],
      ['CALENDAR', 4],
      ['SCHEDOPTIONS', 2],
      ['PROJWBS', 8],
      ['RSRC', 5],
      ['ACTVTYPE', 2],
      ['TASK', 18],
      ['ACTVCODE', 4],
      ['TASKMEMO', 1],
      ['TASKPRED', 21],
      ['TASKRSRC', 4],
      ['TASKACTV', 5],
      ['WBSMEMO', 2],
      ['UDFVALUE', 9],
      ['FUTURETBL', 2],
    ]);
    expect(file.tables.find((table) => table.name === 'FUTURETBL')?.fields).toEqual(['future_id', 'future_name']);
  });

  it('reports what it left out or could not read, and nothing else', () => {
    expect(file.warnings.map(({ code, table, count }) => [code, table, count]).sort()).toEqual([
      // The duplicate of resource 310.
      ['bad-rows', 'RSRC', 1],
      // Relationship 9017 comes from an activity that is not in the file.
      ['external-relationships', null, 1],
      // B1030 names calendar 77.
      ['missing-calendars', null, 1],
      // A code assignment and a resource assignment of activity 99999.
      ['orphan-rows', 'TASKACTV', 1],
      ['orphan-rows', 'TASKRSRC', 1],
      // A WBS row with a value too many, an activity row with one too few.
      ['ragged-rows', 'PROJWBS', 1],
      ['ragged-rows', 'TASK', 1],
      // The total float of A1110 is written "n/a".
      ['unreadable-values', 'TASK', 1],
    ]);
    expect(file.warnings.find((warning) => warning.code === 'bad-rows')?.message).toBe(
      '1 row of RSRC was left out: no id, or the id of an earlier row.',
    );
  });

  it('survives structured cloning with nothing but plain data in it', () => {
    const clone = structuredClone(file);
    expect(clone).toEqual(file);
    // The value an activity has of a code is the same object as the code's own value, also after cloning.
    const zone = clone.activityCodes.find((code) => code.name === 'Zone');
    expect(zone?.assignments.get(503)).toBe(zone?.values.find((value) => value.code === 'N'));
  });
});

describe('projects', () => {
  it('separates the exported projects from the one that is only referred to', () => {
    expect(file.projects.map((project) => project.projectId)).toEqual(['DEPOT', 'ANNEX']);
    expect(file.externalProjects.map((project) => project.projectId)).toEqual(['SUPPLY']);
    expect(file.externalProjects[0].activities.map((activity) => activity.activityId)).toEqual(['S1000']);
  });

  it('reads the dates and settings of a project, and names it after its root WBS node', () => {
    expect(depot).toMatchObject({
      uid: 100,
      projectId: 'DEPOT',
      name: 'Dépôt de Saint-Élie – phase 1',
      dataDate: at('2026-03-16 08:00'),
      plannedStart: at('2026-03-02 08:00'),
      mustFinishBy: at('2026-04-10 17:00'),
      scheduledFinish: at('2026-04-07 16:00'),
      defaultCalendarUid: 3,
      criticalDefinition: { by: 'totalFloat', thresholdHours: 8 },
      scheduleOptions: {
        outOfSequence: 'retainedLogic',
        lagCalendar: 'predecessor',
        totalFloatFrom: 'finish',
        openEndsCritical: false,
        startToStartLagFromEarlyStart: true,
        usesExpectedFinish: true,
      },
    });
    expect(annex).toMatchObject({
      name: 'Annexe technique',
      mustFinishBy: null,
      criticalDefinition: { by: 'longestPath' },
      scheduleOptions: { outOfSequence: 'progressOverride', lagCalendar: 'successor', totalFloatFrom: 'start' },
    });
    expect(projectOf(file, 'SUPPLY').scheduleOptions).toBeNull();
  });

  it('orders the WBS as a tree whatever the order of the rows, with levels and full codes', () => {
    // The file lists MEP, STR, FND, CIV and then the root; siblings sort by P6's sequence number.
    expect(depot.wbs.map((node) => [node.uid, node.level, node.code, node.name, node.parentUid])).toEqual([
      [1000, 0, 'DEPOT', 'Dépôt de Saint-Élie – phase 1', null],
      [1010, 1, 'DEPOT.CIV', 'Génie civil', 1000],
      [1011, 2, 'DEPOT.CIV.FND', 'Fondations', 1010],
      [1012, 2, 'DEPOT.CIV.STR', 'Structure', 1010],
      [1020, 1, 'DEPOT.MEP', 'Réseaux & équipements', 1000],
    ]);
    // ANNEX separates the levels of a code with a slash.
    expect(annex.wbs.map((node) => node.code)).toEqual(['ANNEX', 'ANNEX/A']);
  });
});

describe('activities', () => {
  it('reads type and status, and shows Start and Finish as P6 does', () => {
    // Start is the actual start, else the remaining early start; Finish likewise.
    expect(depot.activities.map(row)).toEqual([
      ['A1000', 'startMilestone', 'completed', at('2026-03-02 08:00'), at('2026-03-02 08:00')],
      ['A1010', 'task', 'completed', at('2026-03-02 08:00'), at('2026-03-06 17:00')],
      ['A1020', 'task', 'inProgress', at('2026-03-09 08:00'), at('2026-03-18 17:00')],
      ['A1030', 'task', 'notStarted', at('2026-03-19 08:00'), at('2026-03-25 17:00')],
      ['A1040', 'task', 'notStarted', at('2026-03-27 17:00'), at('2026-03-30 17:00')],
      ['A1050', 'task', 'notStarted', at('2026-03-19 17:00'), at('2026-03-25 17:00')],
      ['A1060', 'task', 'notStarted', at('2026-03-23 15:00'), at('2026-03-26 15:00')],
      ['A1070', 'finishMilestone', 'notStarted', at('2026-03-30 08:00'), at('2026-03-30 08:00')],
      ['A1080', 'task', 'notStarted', at('2026-03-31 08:00'), at('2026-04-07 16:00')],
      ['A1090', 'finishMilestone', 'notStarted', at('2026-04-07 16:00'), at('2026-04-07 16:00')],
      ['A1100', 'levelOfEffort', 'inProgress', at('2026-03-02 08:00'), at('2026-04-07 16:00')],
      ['A1110', 'wbsSummary', 'inProgress', at('2026-03-02 08:00'), at('2026-04-07 16:00')],
      // Levelled: its remaining early dates are a day later than its early dates.
      ['A1120', 'resourceDependent', 'notStarted', at('2026-03-24 08:00'), at('2026-03-25 17:00')],
    ]);
  });

  it('keeps every date column of an activity, empty ones as null', () => {
    expect(activityOf(file, 'A1020')).toMatchObject({
      uid: 503,
      projectUid: 100,
      wbsUid: 1011,
      calendarUid: 1,
      name: 'Béton de propreté',
      plannedStart: at('2026-03-09 08:00'),
      plannedFinish: at('2026-03-20 17:00'),
      actualStart: at('2026-03-09 08:00'),
      actualFinish: null,
      earlyStart: at('2026-03-16 08:00'),
      earlyFinish: at('2026-03-18 17:00'),
      lateStart: at('2026-03-16 08:00'),
      lateFinish: at('2026-03-18 17:00'),
      remainingEarlyStart: at('2026-03-16 08:00'),
      remainingEarlyFinish: at('2026-03-18 17:00'),
      remainingLateStart: at('2026-03-16 08:00'),
      remainingLateFinish: at('2026-03-18 17:00'),
      expectedFinish: null,
      suspendDate: null,
      resumeDate: null,
      externalEarlyStart: null,
      externalLateFinish: null,
    });
    expect(activityOf(file, 'A1030').expectedFinish).toEqual(at('2026-03-25 17:00'));
    expect(activityOf(file, 'A1010')).toMatchObject({
      suspendDate: at('2026-03-03 17:00'),
      resumeDate: at('2026-03-05 08:00'),
      earlyStart: at('2026-03-16 08:00'),
      lateStart: null,
    });
    expect(activityOf(file, 'A1120')).toMatchObject({
      earlyStart: at('2026-03-23 08:00'),
      remainingEarlyStart: at('2026-03-24 08:00'),
      externalEarlyStart: at('2026-03-20 08:00'),
    });
  });

  it('undoes the doubling of quotes in a name', () => {
    expect(activityOf(file, 'A1030').name).toBe('Fondations "type B"');
  });

  it('gives durations in hours and in days of the activity\'s own calendar', () => {
    const durations = (id: string): number[] => {
      const activity = activityOf(file, id);
      return [
        activity.originalDurationHours,
        activity.originalDurationDays,
        activity.remainingDurationHours,
        activity.remainingDurationDays,
      ];
    };
    // 8 hours to the day on the standard calendar.
    expect(durations('A1020')).toEqual([80, 10, 24, 3]);
    // 24 on the 24-hour calendar: three days of curing.
    expect(durations('A1040')).toEqual([72, 3, 72, 3]);
    // 10 on the six-day calendar.
    expect(durations('A1050')).toEqual([50, 5, 50, 5]);
    // B1030 names a calendar the file lacks; ANNEX's default calendar, 10 hours, stands in.
    expect(durations('B1030')).toEqual([10, 1, 10, 1]);
    expect(activityOf(file, 'B1030').calendarUid).toBeNull();
  });

  it('works out the actual and at-completion durations from the calendar', () => {
    const actual = (id: string): number[] => {
      const activity = activityOf(file, id);
      return [
        activity.actualDurationHours,
        activity.actualDurationDays,
        activity.atCompletionDurationHours,
        activity.atCompletionDurationDays,
      ];
    };
    // Not started, and a milestone that happened at one instant.
    expect(actual('A1030')).toEqual([0, 0, 40, 5]);
    expect(actual('A1000')).toEqual([0, 0, 0, 0]);
    // Mon 2 to Fri 6 March is 40 h, less Wednesday the 4th, when the work was suspended
    // (Tuesday 17:00 to Thursday 08:00).
    expect(actual('A1010')).toEqual([32, 4, 32, 4]);
    // In progress: Mon 9 March 08:00 to the data date, Mon 16 March 08:00, is one working week;
    // 24 h remain.
    expect(actual('A1020')).toEqual([40, 5, 64, 8]);
    // Started Mon 2 March: two working weeks before the data date, 131 h remaining.
    expect(actual('A1100')).toEqual([80, 10, 211, 26.375]);
    // Thu 19 and Fri 20 February on the standard calendar.
    expect(actual('S1000')).toEqual([16, 2, 16, 2]);
  });

  it('gives float in hours and days, and null where P6 leaves it empty or it cannot be read', () => {
    const float = (id: string): (number | null)[] => {
      const activity = activityOf(file, id);
      return [activity.totalFloatHours, activity.totalFloatDays, activity.freeFloatHours, activity.freeFloatDays];
    };
    expect(float('A1060')).toEqual([61, 7.625, 14, 1.75]);
    expect(float('A1050')).toEqual([70, 7, 0, 0]);
    expect(float('A1020')).toEqual([0, 0, 0, 0]);
    expect(float('A1010')).toEqual([null, null, null, null]);
    // "n/a" in the file.
    expect(float('A1110')).toEqual([null, null, null, null]);
  });

  it('computes percent complete by each activity\'s percent-complete type', () => {
    const percent = (id: string): [string, number] => {
      const activity = activityOf(file, id);
      return [activity.percentCompleteType, activity.percentComplete];
    };
    // Duration: 24 of 80 hours remain.
    expect(percent('A1020')).toEqual(['duration', 70]);
    expect(percent('A1010')).toEqual(['duration', 100]);
    expect(percent('A1030')).toEqual(['duration', 0]);
    // Units: 80 actual of 80 + 120 at completion.
    expect(percent('A1100')).toEqual(['units', 40]);
    // Physical: as entered.
    expect(percent('A1110')).toEqual(['physical', 35]);
  });

  it('reads constraints, of which As Late As Possible has no date', () => {
    expect(activityOf(file, 'A1060')).toMatchObject({
      primaryConstraint: { type: 'startOnOrAfter', date: at('2026-03-23 08:00') },
      secondaryConstraint: { type: 'finishOnOrBefore', date: at('2026-04-08 17:00') },
    });
    expect(activityOf(file, 'A1090').primaryConstraint).toEqual({ type: 'mandatoryFinish', date: at('2026-04-07 16:00') });
    expect(activityOf(file, 'A1120').primaryConstraint).toEqual({ type: 'asLateAsPossible', date: null });
    expect(activityOf(file, 'A1020').primaryConstraint).toBeNull();
    expect(activityOf(file, 'A1020').secondaryConstraint).toBeNull();
  });

  it('reads labor and nonlabor units', () => {
    expect(activityOf(file, 'A1100')).toMatchObject({ budgetedLaborUnits: 200, actualLaborUnits: 80, remainingLaborUnits: 120 });
    expect(activityOf(file, 'A1120')).toMatchObject({ budgetedNonlaborUnits: 16, actualNonlaborUnits: 0, remainingNonlaborUnits: 16 });
  });

  it('clears a WBS reference the file cannot honour', () => {
    expect(activityOf(file, 'A1120').wbsUid).toBeNull();
  });
});

describe('critical activities', () => {
  const critical = (target: XerFile['projects'][number]): string[] =>
    target.activities.filter((activity) => activity.critical).map((activity) => activity.activityId);

  it('follows the float threshold of a project that defines critical by total float', () => {
    // DEPOT's threshold is 8 h: A1120 with 6 h of float is critical, A1070 with 47 h is not. The
    // completed activities have no float, and A1110's could not be read.
    expect(critical(depot)).toEqual(['A1020', 'A1030', 'A1040', 'A1080', 'A1090', 'A1100', 'A1120']);
  });

  it('follows P6\'s Longest Path flag in a project that defines critical by longest path', () => {
    // The flag decides, not the float the file also carries.
    expect(critical(annex)).toEqual(['B1000', 'B1010', 'B1020']);
    expect(annex.activities.map((activity) => activity.longestPath)).toEqual([true, true, true, false]);
  });

  it('keeps the Longest Path flag and float path of every activity, whatever the definition', () => {
    expect(depot.activities.filter((activity) => activity.longestPath).map((activity) => activity.activityId)).toEqual([
      'A1020',
      'A1030',
      'A1040',
      'A1080',
      'A1090',
    ]);
    expect(activityOf(file, 'A1040')).toMatchObject({ floatPath: 1, floatPathOrder: 3 });
    expect(activityOf(file, 'A1050')).toMatchObject({ floatPath: null, floatPathOrder: null });
  });
});

describe('resources, codes, fields and notes', () => {
  it('lists resources parents first, with the unit of a material', () => {
    expect(file.resources).toEqual([
      { uid: 300, parentUid: null, resourceId: 'LAB', name: "Main-d'œuvre", type: 'labor', calendarUid: 1, unitOfMeasure: null },
      { uid: 301, parentUid: 300, resourceId: 'LAB.COF', name: 'Coffreurs', type: 'labor', calendarUid: 1, unitOfMeasure: null },
      { uid: 310, parentUid: null, resourceId: 'PUMP', name: 'Pompe 50 m³/h', type: 'nonlabor', calendarUid: 1, unitOfMeasure: null },
      { uid: 320, parentUid: null, resourceId: 'CONC', name: 'Béton C30/37', type: 'material', calendarUid: null, unitOfMeasure: 'm3' },
    ]);
    expect(file.roles).toEqual([{ uid: 400, parentUid: null, roleId: 'CDT', name: 'Conducteur de travaux' }]);
  });

  it('reads assignments with units and costs, actual being regular plus overtime', () => {
    // 20 regular and 1.5 overtime units; 2400 regular and 180 overtime cost. The file writes
    // "9,5" and "1,5" with a decimal comma.
    expect(depot.assignments.find((assignment) => assignment.uid === 7002)).toEqual({
      uid: 7002,
      projectUid: 100,
      activityUid: 503,
      resourceUid: 320,
      roleUid: null,
      // The row does not say; the resource is a material.
      type: 'material',
      budgetedUnits: 30,
      actualUnits: 21.5,
      remainingUnits: 9.5,
      atCompletionUnits: 31,
      budgetedCost: 3600,
      actualCost: 2580,
      remainingCost: 1140,
      atCompletionCost: 3720,
      plannedStart: at('2026-03-09 08:00'),
      plannedFinish: at('2026-03-20 17:00'),
      actualStart: at('2026-03-09 08:00'),
      actualFinish: null,
      remainingEarlyStart: at('2026-03-16 08:00'),
      remainingEarlyFinish: at('2026-03-18 17:00'),
    });
    expect(depot.assignments.map((assignment) => [assignment.uid, assignment.resourceUid, assignment.roleUid])).toEqual([
      [7001, 301, null],
      [7002, 320, null],
      [7003, null, 400],
    ]);
  });

  it('orders activity codes and their values as P6 does, and gives each activity its value', () => {
    expect(file.activityCodes.map((code) => [code.uid, code.name, code.scope, code.projectUid])).toEqual([
      [801, 'Lot', 'project', 100],
      [800, 'Zone', 'global', null],
    ]);
    const zone = file.activityCodes[1];
    // Sud sorts before Nord; Nord's child follows its parent.
    expect(zone.values).toEqual([
      { uid: 8002, parentUid: null, code: 'S', description: 'Sud' },
      { uid: 8001, parentUid: null, code: 'N', description: 'Nord' },
      { uid: 8003, parentUid: 8001, code: 'N1', description: 'Nord – travée 1' },
    ]);
    expect([...zone.assignments].map(([activityUid, value]) => [activityUid, value.code])).toEqual([
      [502, 'N1'],
      [503, 'N'],
      [506, 'S'],
    ]);
  });

  it('reads user-defined fields of each kind of thing, typed by the field', () => {
    const fields = file.userFields.map((field) => [field.label, field.subject, field.type, [...field.values]]);
    expect(fields).toEqual([
      ['Tronçon', 'activity', 'text', [[504, 'Travée 3']]],
      // "12,5" in the file.
      ['Quantité', 'activity', 'number', [[504, 12.5]]],
      ['Livraison', 'activity', 'date', [[504, at('2026-03-24 00:00')]]],
      ['État', 'project', 'indicator', [[100, 'green']]],
      ['Responsable', 'wbs', 'text', [[1011, 'M. Lefèvre']]],
      ['Rang', 'activity', 'integer', [[505, 3]]],
      ['Marché', 'assignment', 'cost', [[7001, 4500]]],
      ['Fournisseur', 'resource', 'text', [[320, "Cimenterie de l'Est"]]],
    ]);
  });

  it('gives notebook entries as stored and as text', () => {
    expect(depot.notes).toEqual([
      {
        subject: 'activity',
        subjectUid: 504,
        topic: 'Contraintes',
        html:
          '<HTML><HEAD><TITLE>Note</TITLE></HEAD><BODY><P>Acc&egrave;s par la rue nord.</P>\n' +
          '<P>Voir plan &quot;F-12&quot; &amp; note&nbsp;3.</P><!-- fin --></BODY></HTML>',
        text: 'Accès par la rue nord.\nVoir plan "F-12" & note 3.',
      },
      {
        subject: 'wbs',
        subjectUid: 1000,
        topic: 'Description',
        html: "<html><body>Dépôt – phase 1<br>Maître d'ouvrage : Ville de Saint-Élie</body></html>",
        text: "Dépôt – phase 1\nMaître d'ouvrage : Ville de Saint-Élie",
      },
    ]);
  });
});

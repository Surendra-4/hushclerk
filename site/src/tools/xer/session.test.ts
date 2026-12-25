import { readSpreadsheet } from '@odt/sheets';
import { describe, expect, it } from 'vitest';
import type { ActivityRow, Filter, Row, ViewUpdate } from './protocol';
import { createSession } from './session';
import type { Session } from './session';
import { depotXer } from './test-support/depot-schedule';
import { GENERATED_BAND_COUNT, generatedActivityId, generatedXer } from './test-support/generated-schedule';

const at = (month: number, day: number, hour = 0): number => Date.UTC(2026, month - 1, day, hour);

const everything = { from: 0, to: 100 };
const noSelection = { rows: everything, keep: null };

/** These tests write no PDF, which is the only thing that needs fonts. */
const noFonts = (): Promise<never> => Promise.reject(new Error('The tests have no fonts'));

async function openDepot(text = depotXer()): Promise<{ session: Session; view: ViewUpdate }> {
  const session = createSession(noFonts);
  const summary = await session.open(new Blob([text]), {});
  return { session, view: session.showProject(summary.projects[0].uid, everything) };
}

/** A row as a planner would name it: the Activity ID, or the name of a band in capitals. */
const label = (row: Row): string => (row.kind === 'activity' ? row.activityId : row.name.toUpperCase());

const labels = (view: ViewUpdate): string[] => view.rows.map(label);

function activity(view: ViewUpdate, activityId: string): ActivityRow {
  const row = view.rows.find((candidate) => candidate.kind === 'activity' && candidate.activityId === activityId);
  if (row?.kind !== 'activity') throw new Error(`No row for ${activityId}`);
  return row;
}

function rowNamed(view: ViewUpdate, name: string): Row {
  const row = view.rows.find((candidate) => label(candidate) === name);
  if (row === undefined) throw new Error(`No row for ${name}`);
  return row;
}

const outlineIndexOf = (view: ViewUpdate, name: string): number => rowNamed(view, name).outlineIndex;

const filter = (fields: Partial<Filter>): Filter => ({ search: '', statuses: [], criticalOnly: false, ...fields });

/** A file whose bytes arrive when the test says so, as those of a file on a network drive arrive when they do. */
class SlowFile extends Blob {
  /** Lets the bytes through. */
  arrive!: () => void;
  readonly #asked = new Promise<void>((resolve) => {
    this.arrive = resolve;
  });

  override async arrayBuffer(): Promise<ArrayBuffer> {
    await this.#asked;
    return super.arrayBuffer();
  }
}

describe('a file that is slow to arrive', () => {
  /** What the page can still do with the schedule on show: its rows, a search, its bands and its export. */
  async function expectOnShow(session: Session, view: ViewUpdate): Promise<void> {
    expect(session.rows(view.viewId, 0, 3)?.map(label)).toEqual(['DEPOT EXTENSION', 'A1000', 'A9000']);
    expect(session.setFilter(filter({ search: 'a2000' }), noSelection).matchCount).toBe(1);
    expect(session.setFilter(filter({}), noSelection).rowCount).toBe(view.rowCount);
    expect(session.setAllCollapsed(true, noSelection).rowCount).toBeLessThan(view.rowCount);
    expect((await session.exportWorkbook()).size).toBeGreaterThan(0);
  }

  it('changes nothing once another file was opened in its place', async () => {
    const session = createSession(noFonts);
    const slow = new SlowFile([generatedXer(20)]);
    const overtaken = session.open(slow, {});
    const summary = await session.open(new Blob([depotXer()]), {});
    const view = session.showProject(summary.projects[0].uid, everything);

    slow.arrive();
    await expect(overtaken).rejects.toMatchObject({ code: 'stopped' });
    await expectOnShow(session, view);
  });

  it('is not opened once it was given up', async () => {
    const session = createSession(noFonts);
    const slow = new SlowFile([depotXer()]);
    const givenUp = session.open(slow, {});
    session.close();
    slow.arrive();
    await expect(givenUp).rejects.toMatchObject({ code: 'stopped' });
    expect(() => session.showProject(1, everything)).toThrow('The open file has no such project');
  });

  it('is not compared once another file was opened, or another version given', async () => {
    const { session } = await openDepot();
    const earlier = depotXer({ dataDate: '2026-03-09 08:00' });
    const slow = new SlowFile([depotXer({ dataDate: '2026-03-23 08:00' })]);
    const overtaken = session.compareWith(slow, {}, noSelection);
    const summary = await session.open(new Blob([depotXer()]), {});
    const view = session.showProject(summary.projects[0].uid, everything);
    slow.arrive();
    await expect(overtaken).rejects.toMatchObject({ code: 'stopped' });
    await expectOnShow(session, view);

    const [first, second] = [new SlowFile([earlier]), new SlowFile([earlier])];
    const [replaced, wanted] = [first, second].map((version) => session.compareWith(version, {}, noSelection));
    second.arrive();
    expect((await wanted).nowShowing).toBeNull();
    first.arrive();
    await expect(replaced).rejects.toMatchObject({ code: 'stopped' });
  });
});

describe('opening a file', () => {
  it('describes each project for the bar above the schedule', async () => {
    const summary = await createSession(noFonts).open(new Blob([depotXer()]), {});
    expect(summary.projects).toEqual([
      {
        uid: summary.projects[0].uid,
        projectId: 'DEPOT',
        name: 'Depot extension',
        dataDate: at(3, 16, 8),
        start: at(3, 2, 8),
        finish: at(5, 1, 16),
        activityCount: 9,
        criticalCount: 5,
        criticalRule: { by: 'totalFloat', thresholdDays: 0 },
        depth: 3,
        longestId: 5,
      },
    ]);
    expect(summary.encoding).toBe('windows-1252');
    expect(summary.suspectEncoding).toBe(false);
    expect(summary.warnings).toEqual([]);
  });

  it('offers every encoding the engine reads, the likeliest first', async () => {
    const { encodings } = await createSession(noFonts).open(new Blob([depotXer()]), {});
    expect(encodings[0]).toEqual({ encoding: 'windows-1252', script: 'Western European' });
    expect(encodings.map((choice) => choice.encoding)).toContain('windows-1251');
    expect(encodings).toHaveLength(15);
  });

  it('passes on why a file cannot be read', async () => {
    const session = createSession(noFonts);
    await expect(session.open(new Blob(['PK\u0003\u0004 not a schedule']), {})).rejects.toMatchObject({ code: 'not-xer' });
    const cutOff = depotXer().replace(/%E\s*$/, '');
    await expect(session.open(new Blob([cutOff]), {})).rejects.toMatchObject({ code: 'truncated' });
  });

  it('reads the part of a cut-off file that is there when asked to, and says so', async () => {
    const cutOff = depotXer().replace(/%E\s*$/, '');
    const summary = await createSession(noFonts).open(new Blob([cutOff]), { allowTruncated: true });
    expect(summary.projects[0].activityCount).toBe(9);
    expect(summary.warnings).toHaveLength(1);
    expect(summary.warnings[0]).toContain('ends without its end marker');
  });

  it('keeps the open schedule when another file cannot be read', async () => {
    const { session, view } = await openDepot();
    await expect(session.open(new Blob(['nothing']), {})).rejects.toMatchObject({ code: 'not-xer' });
    expect(session.rows(view.viewId, 0, 3)?.map(label)).toEqual(['DEPOT EXTENSION', 'A1000', 'A9000']);
  });

  it('says when names were probably read in the wrong encoding, apart from the other warnings', async () => {
    // "Земляные работы" as Windows-1251 bytes, which the engine takes for Windows-1252.
    const cyrillic = [0xc7, 0xe5, 0xec, 0xeb, 0xff, 0xed, 0xfb, 0xe5, 0x20, 0xf0, 0xe0, 0xe1, 0xee, 0xf2, 0xfb];
    const [before, after] = depotXer().split('Excavate foundations');
    const bytes = new Blob([before, new Uint8Array(cyrillic), after]);
    const session = createSession(noFonts);

    const guessed = await session.open(bytes, {});
    expect(guessed.suspectEncoding).toBe(true);
    expect(guessed.warnings).toEqual([]);

    const chosen = await session.open(bytes, { encoding: 'windows-1251' });
    expect(chosen.suspectEncoding).toBe(false);
    const view = session.showProject(chosen.projects[0].uid, everything);
    expect(activity(view, 'A2000').name).toBe('Земляные работы');
  });
});

describe('the rows of a project', () => {
  it('lists bands and activities in WBS order, each at its level', async () => {
    const { view } = await openDepot();
    expect(view.rows.map((row) => `${'  '.repeat(row.level)}${label(row)}`)).toEqual([
      'DEPOT EXTENSION',
      '  A1000',
      '  A9000',
      '  DESIGN',
      '    A1010',
      '    A1020',
      '  CONSTRUCTION',
      '    A3020',
      '    SUBSTRUCTURE',
      '      A2000',
      '      A2010',
      '    SUPERSTRUCTURE',
      '      A3000',
      '      A3010',
    ]);
    expect(view.rowCount).toBe(14);
    expect(view.matchCount).toBe(9);
  });

  it('gives a band its code and the dates rolled up from everything under it', async () => {
    const { view } = await openDepot();
    expect(view.rows[6]).toEqual({
      kind: 'wbs',
      outlineIndex: 6,
      level: 1,
      code: 'DEPOT.CON',
      name: 'Construction',
      start: at(3, 23, 8),
      finish: at(5, 1, 16),
      collapsed: false,
    });
  });

  it('gives an activity the values of P6\u2019s columns, in days', async () => {
    const { view } = await openDepot();
    expect(activity(view, 'A3010')).toMatchObject({
      name: 'Roof covering',
      shape: 'bar',
      status: 'notStarted',
      start: at(4, 13, 8),
      finish: at(4, 22, 12),
      originalDays: 7.5,
      remainingDays: 7.5,
      totalFloatDays: 6.5,
      percentComplete: 0,
      critical: false,
    });
    expect(activity(view, 'A1020')).toMatchObject({ originalDays: 10, remainingDays: 5, percentComplete: 50, critical: true });
    expect(activity(view, 'A1010')).toMatchObject({ totalFloatDays: null, percentComplete: 100, critical: false });
  });

  it('marks actual dates and dates held by a constraint', async () => {
    const { view } = await openDepot();
    expect(activity(view, 'A1010')).toMatchObject({ startMark: 'actual', finishMark: 'actual' });
    expect(activity(view, 'A1020')).toMatchObject({ startMark: 'actual', finishMark: null });
    expect(activity(view, 'A2010')).toMatchObject({ startMark: 'constrained', finishMark: null });
    expect(activity(view, 'A2000')).toMatchObject({ startMark: null, finishMark: null });
  });

  it('says where each bar divides into done and still to do', async () => {
    const { view } = await openDepot();
    expect(activity(view, 'A1010')).toMatchObject({ doneEnd: at(3, 6, 16), restStart: null });
    expect(activity(view, 'A1020')).toMatchObject({ start: at(3, 9, 8), doneEnd: at(3, 16, 8), restStart: at(3, 16, 8) });
    expect(activity(view, 'A2000')).toMatchObject({ doneEnd: null, restStart: at(3, 23, 8) });
  });

  it('draws milestones as milestones', async () => {
    const { view } = await openDepot();
    expect(activity(view, 'A1000').shape).toBe('startMilestone');
    expect(activity(view, 'A9000').shape).toBe('finishMilestone');
  });

  it('hands out the rows asked for and no others', async () => {
    const { session, view } = await openDepot();
    expect(session.rows(view.viewId, 4, 6)?.map(label)).toEqual(['A1010', 'A1020']);
    expect(session.rows(view.viewId, 12, 40)?.map(label)).toEqual(['A3000', 'A3010']);
    expect(session.rows(view.viewId, 40, 50)).toEqual([]);
  });

  it('refuses rows of a view that has changed since', async () => {
    const { session, view } = await openDepot();
    session.setFilter(filter({ search: 'roof' }), noSelection);
    expect(session.rows(view.viewId, 0, 10)).toBeNull();
  });
});

describe('collapsing bands', () => {
  it('hides what is under a band and marks the band as collapsed', async () => {
    const { session, view } = await openDepot();
    const collapsed = session.setCollapsed(outlineIndexOf(view, 'CONSTRUCTION'), true, noSelection);
    expect(labels(collapsed)).toEqual(['DEPOT EXTENSION', 'A1000', 'A9000', 'DESIGN', 'A1010', 'A1020', 'CONSTRUCTION']);
    expect(collapsed.rows[6]).toMatchObject({ kind: 'wbs', collapsed: true });
    expect(collapsed.rowCount).toBe(7);
    expect(collapsed.matchCount).toBe(9);

    const opened = session.setCollapsed(outlineIndexOf(view, 'CONSTRUCTION'), false, noSelection);
    expect(labels(opened)).toEqual(labels(view));
  });

  it('collapses every band but the outermost, and opens them all again', async () => {
    const { session, view } = await openDepot();
    expect(labels(session.setAllCollapsed(true, noSelection))).toEqual([
      'DEPOT EXTENSION',
      'A1000',
      'A9000',
      'DESIGN',
      'CONSTRUCTION',
    ]);
    expect(labels(session.setAllCollapsed(false, noSelection))).toEqual(labels(view));
  });

  it('says where the selected row is afterwards, or that it is hidden', async () => {
    const { session, view } = await openDepot();
    const design = outlineIndexOf(view, 'DESIGN');
    const frame = outlineIndexOf(view, 'A3000');
    expect(session.setCollapsed(design, true, { rows: everything, keep: frame }).keptRow).toBe(10);
    expect(session.setCollapsed(outlineIndexOf(view, 'SUPERSTRUCTURE'), true, { rows: everything, keep: frame }).keptRow).toBe(-1);
  });

  it('opens the bands above a row to reveal it, and answers with the rows around it', async () => {
    const { session, view } = await openDepot();
    session.setAllCollapsed(true, noSelection);
    const revealed = session.reveal(outlineIndexOf(view, 'A3000'), 20);
    expect(labels(revealed)).toEqual([
      'DEPOT EXTENSION',
      'A1000',
      'A9000',
      'DESIGN',
      'CONSTRUCTION',
      'A3020',
      'SUBSTRUCTURE',
      'SUPERSTRUCTURE',
      'A3000',
      'A3010',
    ]);
    expect(revealed.keptRow).toBe(8);
    expect(revealed.from).toBe(0);
  });
});

describe('filtering', () => {
  it('finds activities by a part of their name, under the bands they belong to', async () => {
    const { session } = await openDepot();
    const found = session.setFilter(filter({ search: 'foot' }), noSelection);
    expect(labels(found)).toEqual(['DEPOT EXTENSION', 'CONSTRUCTION', 'SUBSTRUCTURE', 'A2010']);
    expect(found.matchCount).toBe(1);
  });

  it('finds activities by a part of their Activity ID, whatever the capitals', async () => {
    const { session } = await openDepot();
    expect(labels(session.setFilter(filter({ search: 'a30' }), noSelection))).toEqual([
      'DEPOT EXTENSION',
      'CONSTRUCTION',
      'A3020',
      'SUPERSTRUCTURE',
      'A3000',
      'A3010',
    ]);
  });

  it('wants every word of the search in the same activity', async () => {
    const { session } = await openDepot();
    expect(labels(session.setFilter(filter({ search: 'frame  ERECT' }), noSelection))).toEqual([
      'DEPOT EXTENSION',
      'CONSTRUCTION',
      'SUPERSTRUCTURE',
      'A3000',
    ]);
    const none = session.setFilter(filter({ search: 'roof frame' }), noSelection);
    expect(none.rows).toEqual([]);
    expect(none.rowCount).toBe(0);
    expect(none.matchCount).toBe(0);
  });

  it('lists the statuses asked for', async () => {
    const { session } = await openDepot();
    expect(labels(session.setFilter(filter({ statuses: ['completed'] }), noSelection))).toEqual([
      'DEPOT EXTENSION',
      'A1000',
      'DESIGN',
      'A1010',
    ]);
    expect(session.setFilter(filter({ statuses: ['inProgress', 'completed'] }), noSelection).matchCount).toBe(3);
    expect(session.setFilter(filter({ statuses: ['notStarted'] }), noSelection).matchCount).toBe(6);
  });

  it('lists critical activities only', async () => {
    const { session } = await openDepot();
    const critical = session.setFilter(filter({ criticalOnly: true }), noSelection);
    expect(critical.rows.filter((row) => row.kind === 'activity').map(label)).toEqual([
      'A9000',
      'A1020',
      'A2000',
      'A2010',
      'A3000',
    ]);
  });

  it('applies the search, the statuses and critical-only together', async () => {
    const { session } = await openDepot();
    const found = session.setFilter(filter({ search: 'a', statuses: ['notStarted'], criticalOnly: true }), noSelection);
    expect(found.matchCount).toBe(4);
  });

  it('shows everything again once the filter is cleared', async () => {
    const { session, view } = await openDepot();
    session.setFilter(filter({ search: 'roof' }), noSelection);
    expect(labels(session.setFilter(filter({}), noSelection))).toEqual(labels(view));
  });

  it('does not reveal a row the filter leaves out', async () => {
    const { session, view } = await openDepot();
    session.setFilter(filter({ search: 'roof' }), noSelection);
    expect(session.reveal(outlineIndexOf(view, 'A3000'), 20).keptRow).toBe(-1);
  });
});

describe('the driving chain', () => {
  it('lists what drives an activity, earliest first, ending with the activity itself', async () => {
    const { session, view } = await openDepot();
    const chain = session.drivingChain(activity(view, 'A3000').uid);
    const ids = chain.map((link) => link.activityId);
    expect(ids.slice(-3)).toEqual(['A2000', 'A2010', 'A3000']);
    expect(chain.at(-1)).toMatchObject({ isTarget: true, outlineIndex: outlineIndexOf(view, 'A3000') });
    expect(chain.filter((link) => link.isTarget)).toHaveLength(1);
    expect(ids).not.toContain('A3010');
  });
});

describe('a schedule of thousands of activities', () => {
  it('is handed out a few rows at a time, wherever in it they are', async () => {
    const session = createSession(noFonts);
    const summary = await session.open(new Blob([generatedXer(5000)]), {});
    expect(summary.projects[0]).toMatchObject({ activityCount: 5000, depth: 3, longestId: 7 });
    expect(summary.warnings).toEqual([]);

    const view = session.showProject(summary.projects[0].uid, { from: 0, to: 4 });
    expect(view.rowCount).toBe(5000 + GENERATED_BAND_COUNT);
    expect(labels(view)).toEqual(['GENERATED PROGRAMME', 'AREA 1', 'WORK PACKAGE 1.1', generatedActivityId(0)]);

    const last = session.rows(view.viewId, view.rowCount - 2, view.rowCount + 10);
    expect(last?.map(label)).toEqual([generatedActivityId(4799), generatedActivityId(4999)]);
  });

  it('finds one activity among them', async () => {
    const session = createSession(noFonts);
    const summary = await session.open(new Blob([generatedXer(5000)]), {});
    session.showProject(summary.projects[0].uid, everything);
    const found = session.setFilter(filter({ search: generatedActivityId(4321) }), noSelection);
    expect(found.matchCount).toBe(1);
    expect(labels(found)).toEqual(['GENERATED PROGRAMME', 'AREA 13', 'WORK PACKAGE 13.2', generatedActivityId(4321)]);
  });
});

/**
 * The update of 30 March: the frame and the handover finish a week later, the excavation a day
 * earlier, the footings start a day later and finish when they did, the roof covering is gone and
 * cladding has been added.
 */
const update = depotXer({
  dataDate: '2026-03-30 08:00',
  edits: {
    A2000: { earlyStart: '2026-03-20 08:00', earlyFinish: '2026-04-02 16:00' },
    A2010: { earlyStart: '2026-04-07 08:00' },
    A3000: { earlyFinish: '2026-05-08 16:00' },
    A9000: { earlyStart: '2026-05-08 16:00', earlyFinish: '2026-05-08 16:00' },
    A3010: 'delete',
  },
  added: [
    {
      uid: 3030,
      wbs: 122,
      id: 'A3030',
      name: 'Cladding',
      status: 'TK_NotStart',
      original: 40,
      remaining: 40,
      float: 16,
      earlyStart: '2026-04-23 08:00',
      earlyFinish: '2026-04-29 16:00',
    },
  ],
});

describe('comparing two versions', () => {
  it('says how far the finish moved and how many activities slipped, were added and were deleted', async () => {
    const { session } = await openDepot(update);
    const { summary, nowShowing } = await session.compareWith(new Blob([depotXer()]), {}, noSelection);
    expect(nowShowing).toBeNull();
    expect(summary).toEqual({
      earlier: { projectId: 'DEPOT', dataDate: at(3, 16, 8), finish: at(5, 1, 16) },
      later: { projectId: 'DEPOT', dataDate: at(3, 30, 8), finish: at(5, 8, 16) },
      finishSlip: { calendarDays: 7, workingDays: 5 },
      workingDaysApproximate: false,
      matched: 8,
      finishLater: 2,
      finishEarlier: 1,
      added: 1,
      deleted: 1,
      changeCount: 5,
      earlierStart: at(3, 2, 8),
      earlierFinish: at(5, 1, 16),
    });
  });

  it('lists the finishes that moved with the largest slip first, then what was added, then what was deleted', async () => {
    const { session } = await openDepot(update);
    const { view } = await session.compareWith(new Blob([depotXer()]), {}, noSelection);
    // The footings, whose start alone moved, are not among them.
    expect(session.changes(0, 10)).toEqual([
      { kind: 'moved', activityId: 'A3000', name: 'Erect steel frame', finishBefore: at(5, 1, 16), finishAfter: at(5, 8, 16), movedDays: 7, outlineIndex: outlineIndexOf(view, 'A3000') },
      { kind: 'moved', activityId: 'A9000', name: 'Handover', finishBefore: at(5, 1, 16), finishAfter: at(5, 8, 16), movedDays: 7, outlineIndex: outlineIndexOf(view, 'A9000') },
      { kind: 'moved', activityId: 'A2000', name: 'Excavate foundations', finishBefore: at(4, 3, 16), finishAfter: at(4, 2, 16), movedDays: -1, outlineIndex: outlineIndexOf(view, 'A2000') },
      { kind: 'added', activityId: 'A3030', name: 'Cladding', finishBefore: null, finishAfter: at(4, 29, 16), movedDays: null, outlineIndex: outlineIndexOf(view, 'A3030') },
      { kind: 'deleted', activityId: 'A3010', name: 'Roof covering', finishBefore: at(4, 22, 12), finishAfter: null, movedDays: null, outlineIndex: null },
    ]);
    expect(session.changes(1, 3).map((change) => change.activityId)).toEqual(['A9000', 'A2000']);
  });

  it('gives each row the dates it had in the earlier version, for the bar drawn behind its own', async () => {
    const { session } = await openDepot(update);
    const { view } = await session.compareWith(new Blob([depotXer()]), {}, noSelection);
    expect(activity(view, 'A3000').earlier).toEqual({ start: at(4, 13, 8), finish: at(5, 1, 16) });
    // An activity that did not move had the dates it has now.
    expect(activity(view, 'A3020').earlier).toEqual({ start: at(3, 23, 8), finish: at(3, 24, 16) });
    // One whose start alone moved is not in the table of changes, and its earlier bar tells it apart.
    expect(activity(view, 'A2010')).toMatchObject({ start: at(4, 7, 8), earlier: { start: at(4, 6, 8), finish: at(4, 10, 16) } });
    // One that was added had none.
    expect(activity(view, 'A3030').earlier).toBeUndefined();
    // A band had the span of what is still under it.
    expect(rowNamed(view, 'SUPERSTRUCTURE').earlier).toEqual({ start: at(4, 13, 8), finish: at(5, 1, 16) });
    expect(rowNamed(view, 'DEPOT EXTENSION').earlier).toEqual({ start: at(3, 2, 8), finish: at(5, 1, 16) });
  });

  it('puts the later version on show when that is the file that was added', async () => {
    const { session } = await openDepot();
    const { summary, nowShowing, view } = await session.compareWith(new Blob([update]), {}, noSelection);
    expect(nowShowing?.schedule.projects[0]).toMatchObject({ dataDate: at(3, 30, 8), finish: at(5, 8, 16), activityCount: 9 });
    expect(nowShowing?.projectUid).toBe(nowShowing?.schedule.projects[0].uid);
    expect(summary.finishSlip).toEqual({ calendarDays: 7, workingDays: 5 });
    expect(labels(view)).toContain('A3030');
    expect(labels(view)).not.toContain('A3010');
    expect(activity(view, 'A3000').earlier).toEqual({ start: at(4, 13, 8), finish: at(5, 1, 16) });
  });

  it('takes the open schedule for the later one when the data dates do not say', async () => {
    const edited = depotXer({ edits: { A3000: { earlyFinish: '2026-05-08 16:00' } } });
    const { session } = await openDepot(edited);
    const { summary, nowShowing } = await session.compareWith(new Blob([depotXer()]), {}, noSelection);
    expect(nowShowing).toBeNull();
    expect(summary.finishLater).toBe(1);
  });

  it('passes on why the other file cannot be read, and keeps the open schedule', async () => {
    const { session, view } = await openDepot();
    await expect(session.compareWith(new Blob(['nothing']), {}, noSelection)).rejects.toMatchObject({ code: 'not-xer' });
    expect(session.rows(view.viewId, 0, 1)?.map(label)).toEqual(['DEPOT EXTENSION']);
  });

  it('draws no earlier bars once the comparison is removed', async () => {
    const { session } = await openDepot(update);
    await session.compareWith(new Blob([depotXer()]), {}, noSelection);
    const cleared = session.clearComparison(noSelection);
    expect(cleared.rows.every((row) => row.earlier === undefined)).toBe(true);
    expect(session.changes(0, 10)).toEqual([]);
  });
});

describe('exporting', () => {
  it('writes the project on show as a workbook of activities, relationships and WBS', async () => {
    const { session } = await openDepot();
    const sheets = await readSpreadsheet(await session.exportWorkbook(), 'depot.xlsx');
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Activities', 'Relationships', 'WBS']);
    const [activities] = sheets;
    expect(activities.rows).toHaveLength(10);
    expect(activities.rows[0].slice(0, 2)).toEqual(['Activity ID', 'Activity Name']);
    expect(activities.rows.slice(1).map((row) => row[0])).toEqual([
      'A1000',
      'A9000',
      'A1010',
      'A1020',
      'A3020',
      'A2000',
      'A2010',
      'A3000',
      'A3010',
    ]);
  });

  it('adds the comparison to the workbook when there is one', async () => {
    const { session } = await openDepot(update);
    await session.compareWith(new Blob([depotXer()]), {}, noSelection);
    const sheets = await readSpreadsheet(await session.exportWorkbook(), 'depot.xlsx');
    expect(sheets.map((sheet) => sheet.name)).toEqual([
      'Activities',
      'Relationships',
      'WBS',
      'Comparison',
      'Activity Changes',
      'Logic Changes',
    ]);
  });

  it('fetches the fonts of a PDF through the loader it was given', async () => {
    let asked = 0;
    const session = createSession(() => {
      asked++;
      return noFonts();
    });
    const summary = await session.open(new Blob([depotXer()]), {});
    session.showProject(summary.projects[0].uid, everything);
    await expect(session.preloadPdf()).rejects.toThrow('The tests have no fonts');
    await expect(session.exportPdf('a4')).rejects.toThrow('The tests have no fonts');
    expect(asked).toBe(2);
  });
});

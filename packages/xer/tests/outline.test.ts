import { describe, expect, it } from 'vitest';
import { buildOutline } from '../src/index';
import type { Outline, Project } from '../src/index';
import { at, projectOf, readFixture } from './support';

const file = readFixture();

/** Each row as [what it is, level] and, for a WBS band, its rolled-up dates. */
function rows(project: Project, outline: Outline): unknown[][] {
  return outline.rows.map((row) =>
    row.kind === 'wbs'
      ? [project.wbs[row.wbsIndex].code, row.level, row.start, row.finish]
      : [project.activities[row.activityIndex].activityId, row.level],
  );
}

describe('the outline of a project', () => {
  const depot = projectOf(file, 'DEPOT');
  const outline = buildOutline(depot);

  it('lists each WBS band, the activities directly in it by Activity ID, then its child bands', () => {
    expect(rows(depot, outline)).toEqual([
      ['DEPOT', 0, at('2026-03-02 08:00'), at('2026-04-07 16:00')],
      ['A1000', 1],
      ['A1090', 1],
      ['A1100', 1],
      // A1120 names a WBS node the file does not have, so it is listed under the root.
      ['A1120', 1],
      ['DEPOT.CIV', 1, at('2026-03-02 08:00'), at('2026-04-07 16:00')],
      ['A1110', 2],
      // From the start of A1010 to the finish of A1040.
      ['DEPOT.CIV.FND', 2, at('2026-03-02 08:00'), at('2026-03-30 17:00')],
      ['A1010', 3],
      ['A1020', 3],
      ['A1030', 3],
      ['A1040', 3],
      // From the start of A1050 to the milestone A1070.
      ['DEPOT.CIV.STR', 2, at('2026-03-19 17:00'), at('2026-03-30 08:00')],
      ['A1050', 3],
      ['A1060', 3],
      ['A1070', 3],
      ['DEPOT.MEP', 1, at('2026-03-31 08:00'), at('2026-04-07 16:00')],
      ['A1080', 2],
    ]);
  });

  it('gives the date range of the whole project', () => {
    expect([outline.start, outline.finish]).toEqual([at('2026-03-02 08:00'), at('2026-04-07 16:00')]);
    const annex = projectOf(file, 'ANNEX');
    const annexOutline = buildOutline(annex);
    expect([annexOutline.start, annexOutline.finish]).toEqual([at('2026-03-16 08:00'), at('2026-04-10 16:00')]);
    expect(rows(annex, annexOutline)).toEqual([
      ['ANNEX', 0, at('2026-03-16 08:00'), at('2026-04-10 16:00')],
      ['B1020', 1],
      ['ANNEX/A', 1, at('2026-03-16 08:00'), at('2026-04-10 16:00')],
      ['B1000', 2],
      ['B1010', 2],
      ['B1030', 2],
    ]);
  });

  it('leaves a band without activities with no dates', () => {
    const emptied: Project = { ...depot, activities: depot.activities.filter((activity) => activity.wbsUid !== 1020) };
    const band = buildOutline(emptied).rows.find((row) => row.kind === 'wbs' && emptied.wbs[row.wbsIndex].code === 'DEPOT.MEP');
    expect(band).toMatchObject({ start: null, finish: null });
  });

  it('survives structured cloning, referring to the project by position only', () => {
    expect(structuredClone(outline)).toEqual(outline);
    expect(JSON.stringify(outline.rows[1])).toBe('{"kind":"activity","level":1,"activityIndex":0}');
  });
});

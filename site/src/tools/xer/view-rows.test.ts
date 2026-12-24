import { describe, expect, it } from 'vitest';
import { bandsAbove, rowOf, visibleRows } from './view-rows';
import type { OutlineEntry } from './view-rows';

/**
 * An outline written as indented lines: a name in capitals is a band, anything else an activity.
 * Bands and activities are numbered separately, in the order they are listed.
 */
function outlineOf(text: string): { outline: OutlineEntry[]; names: string[] } {
  const outline: OutlineEntry[] = [];
  const names: string[] = [];
  let bands = 0;
  let activities = 0;
  for (const line of text.split('\n')) {
    const name = line.trim();
    if (name === '') continue;
    const level = (line.length - line.trimStart().length) / 2;
    names.push(name);
    outline.push(
      name === name.toUpperCase()
        ? { kind: 'wbs', level, wbsIndex: bands++ }
        : { kind: 'activity', level, activityIndex: activities++ },
    );
  }
  return { outline, names };
}

const { outline, names } = outlineOf(`
PROJECT
  kickoff
  DESIGN
    drawings
    approval
  BUILD
    SUBSTRUCTURE
      excavate
      footings
    SUPERSTRUCTURE
      frame
      roof
  handover
`);

const wbsIndexOf = (name: string): number => {
  const entry = outline[names.indexOf(name)];
  if (entry.kind !== 'wbs') throw new Error(`${name} is not a band`);
  return entry.wbsIndex;
};

const activityIndexOf = (name: string): number => {
  const entry = outline[names.indexOf(name)];
  if (entry.kind !== 'activity') throw new Error(`${name} is not an activity`);
  return entry.activityIndex;
};

function shown(collapsed: string[], passing: string[] | null): string[] {
  const indexes = passing?.map(activityIndexOf);
  const { rows } = visibleRows(
    outline,
    new Set(collapsed.map(wbsIndexOf)),
    indexes === undefined ? null : (activityIndex) => indexes.includes(activityIndex),
  );
  return Array.from(rows, (index) => names[index]);
}

describe('collapsing bands', () => {
  it('shows every row when nothing is collapsed', () => {
    expect(shown([], null)).toEqual(names);
  });

  it('hides everything under a collapsed band, at any depth, and keeps the band', () => {
    expect(shown(['BUILD'], null)).toEqual([
      'PROJECT',
      'kickoff',
      'DESIGN',
      'drawings',
      'approval',
      'BUILD',
      'handover',
    ]);
  });

  it('carries on with the next band at the same level', () => {
    expect(shown(['SUBSTRUCTURE'], null)).toEqual([
      'PROJECT',
      'kickoff',
      'DESIGN',
      'drawings',
      'approval',
      'BUILD',
      'SUBSTRUCTURE',
      'SUPERSTRUCTURE',
      'frame',
      'roof',
      'handover',
    ]);
  });

  it('hides a collapsed band inside a collapsed band only once', () => {
    expect(shown(['BUILD', 'SUPERSTRUCTURE'], null)).toEqual(shown(['BUILD'], null));
  });

  it('leaves only the outermost band when that is collapsed', () => {
    expect(shown(['PROJECT'], null)).toEqual(['PROJECT']);
  });

  it('collapses each of several bands', () => {
    expect(shown(['DESIGN', 'SUBSTRUCTURE', 'SUPERSTRUCTURE'], null)).toEqual([
      'PROJECT',
      'kickoff',
      'DESIGN',
      'BUILD',
      'SUBSTRUCTURE',
      'SUPERSTRUCTURE',
      'handover',
    ]);
  });
});

describe('filtering', () => {
  it('shows the activities that pass under every band above them', () => {
    expect(shown([], ['footings'])).toEqual(['PROJECT', 'BUILD', 'SUBSTRUCTURE', 'footings']);
  });

  it('leaves out a band with nothing to show, and keeps one whose only match is deeper down', () => {
    expect(shown([], ['approval', 'roof'])).toEqual([
      'PROJECT',
      'DESIGN',
      'approval',
      'BUILD',
      'SUPERSTRUCTURE',
      'roof',
    ]);
  });

  it('shows an activity that sits directly under the outermost band', () => {
    expect(shown([], ['handover'])).toEqual(['PROJECT', 'handover']);
    expect(shown([], ['kickoff'])).toEqual(['PROJECT', 'kickoff']);
  });

  it('shows nothing when no activity passes', () => {
    expect(shown([], [])).toEqual([]);
  });

  it('still hides what a collapsed band holds', () => {
    expect(shown(['BUILD'], ['approval', 'roof'])).toEqual(['PROJECT', 'DESIGN', 'approval', 'BUILD']);
  });

  it('counts the activities that pass, hidden by a collapsed band or not', () => {
    const passing = new Set(['approval', 'roof', 'frame'].map(activityIndexOf));
    const passes = (activityIndex: number): boolean => passing.has(activityIndex);
    expect(visibleRows(outline, new Set(), passes).matchCount).toBe(3);
    expect(visibleRows(outline, new Set([wbsIndexOf('BUILD')]), passes).matchCount).toBe(3);
    expect(visibleRows(outline, new Set([wbsIndexOf('PROJECT')]), null).matchCount).toBe(8);
  });
});

describe('an outline without bands', () => {
  const flat = outlineOf('one\ntwo\nthree');

  it('shows its activities, filtered or not', () => {
    expect(Array.from(visibleRows(flat.outline, new Set(), null).rows)).toEqual([0, 1, 2]);
    expect(Array.from(visibleRows(flat.outline, new Set(), (index) => index !== 1).rows)).toEqual([0, 2]);
  });
});

describe('rowOf', () => {
  const { rows } = visibleRows(outline, new Set([wbsIndexOf('DESIGN')]), null);

  it('finds the row a position in the outline shows at', () => {
    expect(rowOf(rows, names.indexOf('PROJECT'))).toBe(0);
    expect(rowOf(rows, names.indexOf('DESIGN'))).toBe(2);
    expect(rowOf(rows, names.indexOf('BUILD'))).toBe(3);
    expect(rowOf(rows, names.indexOf('handover'))).toBe(rows.length - 1);
  });

  it('says when a position is hidden', () => {
    expect(rowOf(rows, names.indexOf('drawings'))).toBe(-1);
    expect(rowOf(new Int32Array(0), 0)).toBe(-1);
  });
});

describe('bandsAbove', () => {
  const bandNames = (name: string): string[] =>
    bandsAbove(outline, names.indexOf(name)).map((wbsIndex) => names[outline.findIndex((e) => e.kind === 'wbs' && e.wbsIndex === wbsIndex)]);

  it('lists the bands an activity is under, innermost first', () => {
    expect(bandNames('roof')).toEqual(['SUPERSTRUCTURE', 'BUILD', 'PROJECT']);
    expect(bandNames('handover')).toEqual(['PROJECT']);
  });

  it('lists the bands above a band', () => {
    expect(bandNames('SUBSTRUCTURE')).toEqual(['BUILD', 'PROJECT']);
    expect(bandNames('PROJECT')).toEqual([]);
  });
});

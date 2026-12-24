import { describe, expect, it } from 'vitest';
import { apply, RENAME, rule, scan, variant, withoutCalcPr, withoutRecalculation } from './helpers';

const WORKBOOK = 'xl/workbook.xml';

/**
 * A formula's result is stored next to the formula, and Excel shows the stored one until it
 * calculates again. So a workbook that has been changed asks to be calculated in full when it is
 * opened: calcPr/@fullCalcOnLoad. The fixtures, written with openpyxl, already ask; the variants
 * here are what Excel itself writes (a calcPr that does not) and what other writers leave out.
 */
describe.each([
  { file: 'excel/plain.xlsx', prefix: '' },
  { file: 'excel/prefixed.xlsx', prefix: 'x:' },
  { file: 'excel/strict.xlsx', prefix: '' },
])('recalculation on opening, $file', ({ file, prefix }) => {
  it('leaves a workbook part alone that already asks for it', async () => {
    const { changed } = await apply(file, [RENAME]);
    expect(changed).not.toContain(WORKBOOK);
  });

  it('adds the request to a calcPr that does not make it', async () => {
    const workbook = await variant(file, { [WORKBOOK]: withoutRecalculation });
    const { changed, before, after } = await apply(workbook, [RENAME]);
    expect(before.get(WORKBOOK)).toContain(`<${prefix}calcPr calcId="124519"/>`);
    expect(after.get(WORKBOOK)).toContain(`<${prefix}calcPr fullCalcOnLoad="1" calcId="124519"/>`);
    expect(changed).toContain(WORKBOOK);
  });

  it('turns the request on where the workbook turns it off', async () => {
    const workbook = await variant(file, {
      [WORKBOOK]: (xml) => xml.replace('fullCalcOnLoad="1"', 'fullCalcOnLoad="0"'),
    });
    const { after } = await apply(workbook, [RENAME]);
    expect(after.get(WORKBOOK)).toContain(`<${prefix}calcPr calcId="124519" fullCalcOnLoad="1"/>`);
  });

  it('gives a workbook without a calcPr one, in its place and with the prefix of its elements', async () => {
    const workbook = await variant(file, { [WORKBOOK]: withoutCalcPr });
    const { before, after } = await apply(workbook, [RENAME]);
    expect(before.get(WORKBOOK)).not.toContain('calcPr');
    expect(after.get(WORKBOOK)).toContain(
      `<${prefix}definedNames/><${prefix}calcPr fullCalcOnLoad="1"/></${prefix}workbook>`,
    );
  });

  it('does not touch the workbook when nothing is written', async () => {
    const workbook = await variant(file, { [WORKBOOK]: withoutRecalculation });
    const everyMatch = (await scan(workbook, [RENAME])).matches.map((match) => match.id);
    expect(everyMatch.length).toBeGreaterThan(0);
    const allExcluded = await apply(workbook, [RENAME], {}, everyMatch);
    expect(allExcluded.result.output).toBeNull();
    expect(allExcluded.changed).toEqual([]);
    const noMatch = await apply(workbook, [rule('no such text', 'anything')]);
    expect(noMatch.result.output).toBeNull();
  });
});

describe('recalculation on opening, a workbook with more after its calculation settings', () => {
  // LibreOffice wrote this one: calcPr without the request, followed by an extension list.
  const FILE = 'excel/drawing.xlsx';

  it('adds the request to the calcPr that is there', async () => {
    const { after } = await apply(FILE, [RENAME]);
    expect(after.get(WORKBOOK)).toContain('</sheets><calcPr fullCalcOnLoad="1" iterateCount="100" ');
  });

  it('puts a new calcPr ahead of the elements that have to follow it', async () => {
    const workbook = await variant(FILE, { [WORKBOOK]: withoutCalcPr });
    const { after } = await apply(workbook, [RENAME]);
    expect(after.get(WORKBOOK)).toContain('</sheets><calcPr fullCalcOnLoad="1"/><extLst>');
  });
});

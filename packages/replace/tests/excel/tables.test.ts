import { describe, expect, it } from 'vitest';
import { apply, issueMessages, RENAME, scan, summary } from './helpers';

const HEADER = 'it is a table column header, and formulas and the table definition refer to it by name.';
const TOTAL = 'it is a label in a table totals row, which the table definition repeats.';

describe('tables over shared strings', () => {
  const FILE = 'excel/table.xlsx';
  const STRINGS = 'xl/sharedStrings.xml';

  it('reports a header string instead of offering it, along with the cells that share it', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(summary(report.matches)).toEqual([
      'cell | Data!E2 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!C3 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Costs!D1 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Costs!A2 | Acme Pvt Ltd -> Nova Technologies | x1',
    ]);
    expect(issueMessages(report, 'left-unchanged')).toEqual([
      // E1 repeats the header text of A1, and C2 that of C1: one stored string each.
      `“Acme Pvt Ltd” in Data!A1 and 1 more cell with the same text was left unchanged: ${HEADER}`,
      `“Acme Pvt Ltd” in Data!C1 and 1 more cell with the same text was left unchanged: ${HEADER}`,
      `“Acme Pvt Ltd” in Costs!A4 was left unchanged: ${TOTAL}`,
    ]);
    expect(report.issues.every((issue) => issue.severity === 'warning' && issue.part === STRINGS)).toBe(true);
  });

  it('changes the other strings and leaves the table parts byte for byte', async () => {
    const { result, changed, after } = await apply(FILE, [RENAME]);
    expect(result.applied).toBe(4);
    expect(changed).toEqual([STRINGS]);
    const strings = after.get(STRINGS);
    for (const kept of ['Acme Pvt Ltd revenue', 'Acme Pvt Ltd', 'Acme Pvt Ltd total']) {
      expect(strings).toContain(`<si><t>${kept}</t></si>`);
    }
    for (const written of ['Nova Technologies India', 'Report for Nova Technologies', 'Nova Technologies licence']) {
      expect(strings).toContain(`<si><t>${written}</t></si>`);
    }
    expect(after.get('xl/tables/table1.xml')).toContain('<tableColumn id="1" name="Acme Pvt Ltd revenue"/>');
    expect(after.get('xl/tables/table2.xml')).toContain('totalsRowLabel="Acme Pvt Ltd total"');
  });
});

describe('tables over inline strings', () => {
  const FILE = 'excel/table-inline.xlsx';

  it('reports the header cells and offers the rest', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(summary(report.matches)).toEqual([
      'cell | Data!E1 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!C2 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!E2 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!C3 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Costs!D1 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Costs!A2 | Acme Pvt Ltd -> Nova Technologies | x1',
    ]);
    expect(issueMessages(report, 'left-unchanged')).toEqual([
      `“Acme Pvt Ltd” in Data!A1 was left unchanged: ${HEADER}`,
      `“Acme Pvt Ltd” in Data!C1 was left unchanged: ${HEADER}`,
      `“Acme Pvt Ltd” in Costs!A4 was left unchanged: ${TOTAL}`,
    ]);
  });

  it('keeps the header and totals cells as the table parts have them', async () => {
    const { changed, after } = await apply(FILE, [RENAME]);
    expect(changed).toEqual(['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
    const data = after.get('xl/worksheets/sheet1.xml');
    expect(data).toContain('<c r="A1" t="inlineStr"><is><t>Acme Pvt Ltd revenue</t></is></c>');
    expect(data).toContain('<c r="C1" t="inlineStr"><is><t>Acme Pvt Ltd</t></is></c>');
    expect(data).toContain('<c r="C2" t="inlineStr"><is><t>Nova Technologies</t></is></c>');
    expect(data).toContain('<c r="E1" t="inlineStr"><is><t>Nova Technologies revenue</t></is></c>');
    const costs = after.get('xl/worksheets/sheet2.xml');
    expect(costs).toContain('<c r="A4" t="inlineStr"><is><t>Acme Pvt Ltd total</t></is></c>');
    expect(costs).toContain('<c r="A2" t="inlineStr"><is><t>Nova Technologies licence</t></is></c>');
  });
});

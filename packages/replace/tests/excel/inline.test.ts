import { describe, expect, it } from 'vitest';
import { apply, issueMessages, RENAME, rule, scan, summary } from './helpers';

const FILE = 'excel/inline.xlsx';
const SHEET = 'xl/worksheets/sheet1.xml';

describe('inline strings', () => {
  it('reports each cell under its address, also where rows and cells leave their position out', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(summary(report.matches)).toEqual([
      'cell | Sheet1!A1 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Sheet1!B1 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Sheet1!A2 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Sheet1!C5 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Sheet1!D5 | Acme Pvt Ltd -> Nova Technologies | x1',
    ]);
    expect(report.matches.map((match) => match.mixedFormatting)).toEqual([false, true, false, false, false]);
    expect(new Set(report.matches.map((match) => match.part))).toEqual(new Set([SHEET]));
  });

  it('rewrites the text inside the cells and nothing around it', async () => {
    const { result, changed, after } = await apply(FILE, [RENAME]);
    expect(result.applied).toBe(5);
    expect(changed).toEqual([SHEET]);
    const sheet = after.get(SHEET);
    expect(sheet).toContain('<c r="A1" t="inlineStr"><is><t>Nova Technologies</t></is></c>');
    expect(sheet).toContain(
      '<c r="B1" t="inlineStr"><is><r><rPr><b/></rPr><t xml:space="preserve">Nova Technologies</t></r>' +
        '<r><t xml:space="preserve"> invoice</t></r></is></c>',
    );
    expect(sheet).toContain('<row><c t="inlineStr"><is><t>Paid by Nova Technologies</t></is></c>');
    expect(sheet).toContain('<c r="C5" t="inlineStr"><is><t>R&amp;D at Nova Technologies &lt;Pune&gt;</t></is></c>');
    expect(sheet).toContain('<c t="inlineStr"><is><t xml:space="preserve"> Nova Technologies </t></is></c>');
  });

  it('leaves the result of a formula alone, and says so', async () => {
    const { result, after } = await apply(FILE, [RENAME]);
    expect(after.get(SHEET)).toContain('<c r="B7" t="str"><f>A1&amp;"!"</f><v>Acme Pvt Ltd!</v></c>');
    expect(issueMessages(result, 'left-unchanged')).toEqual([
      '"Acme Pvt Ltd" in the formula results of Sheet1 was left unchanged: they are worked out again from their formulas when Excel recalculates.',
    ]);
  });

  it('drops a formatted run that a replacement leaves without text', async () => {
    const { after } = await apply(FILE, [rule('Acme ', '', { matchCase: true })]);
    const sheet = after.get(SHEET);
    expect(sheet).toContain('<c r="A1" t="inlineStr"><is><t>Pvt Ltd</t></is></c>');
    expect(sheet).toContain('<c r="B1" t="inlineStr"><is><r><t>Pvt Ltd invoice</t></r></is></c>');
  });
});

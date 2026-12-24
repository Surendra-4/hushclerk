import { describe, expect, it } from 'vitest';
import { apply, issueMessages, RENAME, scan, summary } from './helpers';

/**
 * plain.xlsx holds one of everything: shared, formatted and inline strings, a table, a page header
 * and footer, a text box and a document property. prefixed.xlsx and strict.xlsx are the same
 * workbook written with an x: prefix on every SpreadsheetML element, and in the ISO Strict
 * namespaces.
 */
const EXPECTED = [
  'cell | Summary!B1 | Acme Pvt Ltd -> Nova Technologies | x1',
  'sheet-header | Summary: page header | Acme Pvt Ltd -> Nova Technologies | x1',
  'sheet-header | Summary: page footer | Acme Pvt Ltd -> Nova Technologies | x1',
  'cell | Summary!A1 | Acme Pvt Ltd -> Nova Technologies | x1',
  'cell | Summary!A2 | Acme Pvt Ltd -> Nova Technologies | x1',
  'cell | Summary!A3, Summary!B3, Summary!C3 | Acme Pvt Ltd -> Nova Technologies | x3',
  'cell | Data!B2 | Acme Pvt Ltd -> Nova Technologies | x1',
  'text-box | Summary: text box | Acme Pvt Ltd -> Nova Technologies | x1',
  'property | Document property: Company | Acme Pvt Ltd -> Nova Technologies | x1',
];
const HEADER_ISSUE =
  '"Acme Pvt Ltd" in Data!A1 was left unchanged: it is a table column header, and formulas and the table definition refer to it by name.';
const CHANGED = ['docProps/app.xml', 'xl/drawings/drawing1.xml', 'xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml'];

describe.each([
  { file: 'excel/plain.xlsx', prefix: '' },
  { file: 'excel/prefixed.xlsx', prefix: 'x:' },
  { file: 'excel/strict.xlsx', prefix: '' },
])('$file', ({ file, prefix }) => {
  it('gives the same report whatever prefix or namespace the workbook uses', async () => {
    const report = await scan(file, [RENAME]);
    expect(report.kind).toBe('excel');
    expect(summary(report.matches)).toEqual(EXPECTED);
    expect(issueMessages(report, 'left-unchanged')).toEqual([HEADER_ISSUE]);
  });

  it('writes the same changes', async () => {
    const { result, changed, after } = await apply(file, [RENAME]);
    expect(result.applied).toBe(EXPECTED.length);
    expect(changed).toEqual(CHANGED);
    const strings = after.get('xl/sharedStrings.xml');
    expect(strings).toContain(`<${prefix}si><${prefix}t>Nova Technologies</${prefix}t></${prefix}si>`);
    expect(strings).toContain(`<${prefix}si><${prefix}t>Client: Nova Technologies</${prefix}t></${prefix}si>`);
    expect(strings).toContain(`<${prefix}si><${prefix}t>Acme Pvt Ltd revenue</${prefix}t></${prefix}si>`);
    expect(strings).toContain(
      `<${prefix}si><${prefix}r><${prefix}t xml:space="preserve">Nova Technologies</${prefix}t></${prefix}r>` +
        `<${prefix}r><${prefix}t xml:space="preserve"> annual report</${prefix}t></${prefix}r></${prefix}si>`,
    );
    const sheet = after.get('xl/worksheets/sheet1.xml');
    expect(sheet).toContain(`<${prefix}is><${prefix}t>Inline Nova Technologies</${prefix}t></${prefix}is>`);
    expect(sheet).toContain(`<${prefix}oddHeader>&amp;L&amp;"Arial,Bold"&amp;12Nova Technologies&amp;RPage &amp;P</${prefix}oddHeader>`);
    expect(sheet).toContain(`<${prefix}oddFooter>&amp;CR&amp;&amp;D by Nova Technologies</${prefix}oddFooter>`);
    expect(after.get('xl/drawings/drawing1.xml')).toContain('<a:t>Nova Technologies</a:t>');
    expect(after.get('docProps/app.xml')).toContain('<Company>Nova Technologies</Company>');
  });
});

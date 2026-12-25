import { describe, expect, it } from 'vitest';
import { apply, issueMessages, RENAME, scan, summary, variant } from './helpers';

describe('a chart on a sheet of its own', () => {
  const FILE = 'excel/chartsheet.xlsx';

  it('is reached through the chart sheet, whose page header is read like any other', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(report.issues).toEqual([]);
    expect(summary(report.matches)).toEqual([
      'sheet-header | Overview: page header | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!A2 | Acme Pvt Ltd -> Nova Technologies | x1',
      'chart | Overview: chart | Acme Pvt Ltd -> Nova Technologies | x1',
    ]);
  });

  it('is rewritten with the chart sheet and the cells', async () => {
    const { changed, after } = await apply(FILE, [RENAME]);
    expect(changed).toEqual(['xl/charts/chart1.xml', 'xl/chartsheets/sheet1.xml', 'xl/sharedStrings.xml']);
    expect(after.get('xl/chartsheets/sheet1.xml')).toContain('<oddHeader>&amp;CNova Technologies charts</oddHeader>');
    expect(after.get('xl/charts/chart1.xml')).toContain('<a:t>Nova Technologies by region</a:t>');
  });
});

describe('the cells a PivotTable is built from', () => {
  const FIELD = 'it names a PivotTable field, and the PivotTable finds its data under that name.';

  it('keep their headings, which the PivotTable knows its fields by', async () => {
    const pivoted = await variant('excel/strings.xlsx', {
      'xl/pivotCache/pivotCacheDefinition1.xml':
        '<pivotCacheDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<cacheSource type="worksheet"><worksheetSource ref="A1:B40" sheet="Summary"/></cacheSource>' +
        '<cacheFields count="2"><cacheField name="Acme Pvt Ltd"/><cacheField name="Client: Acme Pvt Ltd"/></cacheFields>' +
        '</pivotCacheDefinition>',
      'xl/_rels/workbook.xml.rels': (xml) =>
        xml.replace(
          '</Relationships>',
          '<Relationship Id="rId99" Target="pivotCache/pivotCacheDefinition1.xml" ' +
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotCacheDefinition"/></Relationships>',
        ),
    });
    const report = await scan(pivoted, [RENAME]);
    expect(issueMessages(report, 'left-unchanged')).toEqual(
      expect.arrayContaining([
        `“Acme Pvt Ltd” in Summary!A1 and 1 more cell with the same text was left unchanged: ${FIELD}`,
        `“Acme Pvt Ltd” in Summary!B1 and 39 more cells with the same text was left unchanged: ${FIELD}`,
      ]),
    );
    // The first row is fixed; the rows under it are data and still offered.
    expect(summary(report.matches)[0]).toBe('cell | Summary!A2 | Acme Pvt Ltd -> Nova Technologies | x1');

    // What the PivotTable has stored stays as it was: Excel reads the cells again when it is refreshed.
    const { changed } = await apply(pivoted, [RENAME]);
    expect(changed).toContain('xl/sharedStrings.xml');
    expect(changed).not.toContain('xl/pivotCache/pivotCacheDefinition1.xml');
  });
});

describe('workbooks with something wrong in them', () => {
  it('counts the workbook as damaged when a table part cannot be read', async () => {
    // Without the table there is no telling which cells are its headers, so nothing may be changed.
    const broken = await variant('excel/table.xlsx', { 'xl/tables/table1.xml': () => '<table ref="A1:C4"' });
    const report = await scan(broken, [RENAME]);
    expect(report.matches).toEqual([]);
    expect(report.issues.map((issue) => issue.code)).toEqual(['damaged']);
  });

  it('passes over a sheet whose part is missing', async () => {
    const partial = await variant('excel/strings.xlsx', { 'xl/worksheets/sheet2.xml': null });
    const report = await scan(partial, [RENAME]);
    expect(report.issues.filter((issue) => issue.code !== 'left-unchanged')).toEqual([]);
    // Data!A1 showed the first string too; with that sheet gone only Summary!A1 does.
    expect(summary(report.matches)[0]).toBe('cell | Summary!A1 | Acme Pvt Ltd -> Nova Technologies | x1');
    expect(report.matches.filter((match) => match.where.label.startsWith('Data!'))).toEqual([]);
  });

  it('leaves a part that carries a DOCTYPE as it is, and says so', async () => {
    // Text that used an entity declared there could not be written back as it was.
    const declared = await variant('excel/strings.xlsx', {
      'xl/sharedStrings.xml': (xml) => xml.replace('<sst ', '<!DOCTYPE sst [<!ENTITY company "Acme Pvt Ltd">]>\n<sst '),
    });
    const { result, changed } = await apply(declared, [RENAME]);
    expect(result.matches).toEqual([]);
    expect(changed).toEqual([]);
    expect(result.issues.filter((issue) => issue.code === 'part-unreadable').map((issue) => issue.message)).toEqual([
      'One part of this file (xl/sharedStrings.xml) is not in the form Excel writes it in (it starts with a DOCTYPE), so it was left unchanged.',
    ]);
  });

  it('ignores a cell that points far past the end of the string table', async () => {
    const stray = await variant('excel/strings.xlsx', {
      'xl/worksheets/sheet2.xml': (xml) =>
        xml.replace('</sheetData>', '<row r="99"><c r="A99" t="s"><v>4000000000</v></c></row></sheetData>'),
    });
    const report = await scan(stray, [RENAME]);
    expect(summary(report.matches)).toEqual(summary((await scan('excel/strings.xlsx', [RENAME])).matches));
  });
});

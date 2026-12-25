import { describe, expect, it } from 'vitest';
import { apply, issueMessages, RENAME, scan, summary, variant } from './helpers';

const FILE = 'excel/drawing.xlsx';
const STRINGS = 'xl/sharedStrings.xml';
const DRAWING = 'xl/drawings/drawing1.xml';
const CHART = 'xl/charts/chart1.xml';
const WORKBOOK = 'xl/workbook.xml';

describe('SmartArt in a workbook', () => {
  it('is not looked at, unlike SmartArt in a document or a presentation', async () => {
    const MAIN = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
    const DIAGRAM = 'http://schemas.microsoft.com/office/drawing/2008/diagram';
    const words = '<a:p><a:r><a:t>Acme Pvt Ltd</a:t></a:r></a:p>';
    // Office keeps SmartArt twice: the data it edits, and the drawing it made of it.
    const file = await variant(FILE, {
      'xl/drawings/_rels/drawing1.xml.rels': (xml) =>
        xml.replace(
          '</Relationships>',
          '<Relationship Id="rId8" Target="../diagrams/data1.xml" ' +
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData"/>' +
            '<Relationship Id="rId9" Target="../diagrams/drawing1.xml" ' +
            'Type="http://schemas.microsoft.com/office/2007/relationships/diagramDrawing"/></Relationships>',
        ),
      'xl/diagrams/data1.xml':
        `<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" ${MAIN}><dgm:ptLst>` +
        `<dgm:pt modelId="1"><dgm:t>${words}</dgm:t></dgm:pt></dgm:ptLst><dgm:extLst><a:ext uri="${DIAGRAM}">` +
        `<dsp:dataModelExt xmlns:dsp="${DIAGRAM}" relId="rId9"/></a:ext></dgm:extLst></dgm:dataModel>`,
      'xl/diagrams/drawing1.xml':
        `<dsp:drawing xmlns:dsp="${DIAGRAM}" ${MAIN}><dsp:spTree><dsp:sp><dsp:txBody>${words}</dsp:txBody></dsp:sp></dsp:spTree></dsp:drawing>`,
    });
    const { changed } = await apply(file, [RENAME]);
    expect(changed).toEqual([CHART, DRAWING, STRINGS, WORKBOOK]);
  });
});

describe('text boxes and charts', () => {
  it('reports text boxes and chart text, but not the labels a chart copies from cells', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(report.issues).toEqual([]);
    expect(summary(report.matches)).toEqual([
      'cell | Sales!B1 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Sales!A2 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Sales!A3 | Acme Pvt Ltd -> Nova Technologies | x1',
      'text-box | Sales: text box | Acme Pvt Ltd -> Nova Technologies | x1',
      'text-box | Sales: text box | Acme Pvt Ltd -> Nova Technologies | x1',
      'chart | Sales: chart | Acme Pvt Ltd -> Nova Technologies | x1',
    ]);
    expect(report.matches.map((match) => match.part)).toEqual([STRINGS, STRINGS, STRINGS, DRAWING, DRAWING, CHART]);
    // The title is the chart's own text; series names and categories are cached cell text.
    expect(report.matches[5]).toMatchObject({ found: 'Acme Pvt Ltd', after: ' sales' });
  });

  it('changes the cached labels in step with the cells they copy', async () => {
    const { result, changed, after } = await apply(FILE, [RENAME]);
    expect(result.applied).toBe(6);
    // The workbook part changes too: it now asks to be recalculated when it is opened.
    expect(changed).toEqual([CHART, DRAWING, STRINGS, WORKBOOK]);
    const chart = after.get(CHART);
    expect(chart).toContain('<a:t>Nova Technologies sales</a:t>');
    expect(chart).toContain('<c:f>Sales!B1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Nova Technologies revenue</c:v>');
    expect(chart).toContain('<c:pt idx="0"><c:v>Nova Technologies North</c:v></c:pt><c:pt idx="1"><c:v>Nova Technologies South</c:v>');
    expect(chart).not.toContain('Acme');
    const drawing = after.get(DRAWING);
    expect(drawing).toContain('<a:t>Prepared for </a:t></a:r><a:r><a:rPr lang="en-US" sz="1100" b="1"/><a:t>Nova Technologies</a:t>');
    expect(drawing).toContain('<a:t>Nova Technologies</a:t></a:r>');
    expect(drawing).toContain('<a:t> board copy</a:t>');
    expect(drawing).not.toContain('Acme');
  });

  it('keeps a cached label when the match in its cell is excluded', async () => {
    const { result, after } = await apply(FILE, [RENAME], {}, [1]);
    expect(result.applied).toBe(5);
    expect(after.get(STRINGS)).toContain('<t xml:space="preserve">Acme Pvt Ltd North</t>');
    const chart = after.get(CHART);
    expect(chart).toContain('<c:pt idx="0"><c:v>Acme Pvt Ltd North</c:v></c:pt><c:pt idx="1"><c:v>Nova Technologies South</c:v>');
  });

  it('keeps a cached label that copies a table header, as the header itself is kept', async () => {
    const tabled = await variant(FILE, {
      'xl/tables/table1.xml':
        '<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Sales" displayName="Sales" ref="A1:B4">' +
        '<autoFilter ref="A1:B4"/><tableColumns count="2"><tableColumn id="1" name="Office"/>' +
        '<tableColumn id="2" name="Acme Pvt Ltd revenue"/></tableColumns></table>',
      'xl/worksheets/_rels/sheet1.xml.rels': (xml) =>
        xml.replace(
          '</Relationships>',
          '<Relationship Id="rId9" Target="../tables/table1.xml" ' +
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table"/></Relationships>',
        ),
    });
    const { result, after } = await apply(tabled, [RENAME]);
    // Sales!B1 heads a table column and names the chart's series: neither the cell nor the cached name is offered.
    expect(summary(result.matches)).toEqual([
      'cell | Sales!A2 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Sales!A3 | Acme Pvt Ltd -> Nova Technologies | x1',
      'text-box | Sales: text box | Acme Pvt Ltd -> Nova Technologies | x1',
      'text-box | Sales: text box | Acme Pvt Ltd -> Nova Technologies | x1',
      'chart | Sales: chart | Acme Pvt Ltd -> Nova Technologies | x1',
    ]);
    expect(issueMessages(result, 'left-unchanged')).toEqual([
      '“Acme Pvt Ltd” in Sales!B1 was left unchanged: it is a table column header, and formulas and the table definition refer to it by name.',
    ]);
    expect(after.get(STRINGS)).toContain('<t xml:space="preserve">Acme Pvt Ltd revenue</t>');
    const chart = after.get(CHART);
    expect(chart).toContain('<c:f>Sales!B1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Acme Pvt Ltd revenue</c:v>');
    expect(chart).toContain('<c:pt idx="0"><c:v>Nova Technologies North</c:v></c:pt><c:pt idx="1"><c:v>Nova Technologies South</c:v>');
    expect(chart).toContain('<a:t>Nova Technologies sales</a:t>');
  });
});

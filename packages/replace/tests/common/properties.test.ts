import { createScanner } from '@odt/xml';
import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { commonPlanner } from '../../src/common';
import { BOUND_TEXT } from '../../src/common/properties';
import type { EnginePlanners, FormatPlanner } from '../../src/core/contract';
import { applyToFile, scanFile } from '../../src/core/engine';
import type { EngineOptions } from '../../src/types';
import { apply, issueMessages, RENAME, rule, scan, summary, variant } from '../excel/helpers';

const WORKBOOK = 'common/properties-workbook.xlsx';
const DOCUMENT = 'common/properties-document.docx';
const DECK = 'common/properties-deck.pptx';

const DOMAIN = rule('acme-pvt.example', 'nova-tech.example');
const ONLY_PROPERTIES = { linkTargets: false };

function property(name: string, found = 'Acme Pvt Ltd', replacement = 'Nova Technologies'): string {
  return `property | Document property: ${name} | ${found} -> ${replacement} | x1`;
}

describe('document properties', () => {
  it('reports the properties of a workbook, its custom properties and its custom XML data', async () => {
    const report = await scan(WORKBOOK, [RENAME], ONLY_PROPERTIES);
    expect(report.kind).toBe('excel');
    expect(summary(report.matches)).toEqual([
      // In the order docProps/core.xml lists them.
      property('Author'),
      property('Title'),
      property('Comments'),
      property('Subject'),
      property('Last modified by'),
      property('Category'),
      property('Keywords'),
      property('Manager'),
      property('Company'),
      property('Client'),
      property('Client Name'),
    ]);
    expect(report.matches.map((match) => match.part)).toEqual([
      ...Array<string>(7).fill('docProps/core.xml'),
      'docProps/app.xml',
      'docProps/app.xml',
      'docProps/custom.xml',
      'customXml/item1.xml',
    ]);
  });

  it('reports the same properties in a Word document, with the data its cover page is filled from', async () => {
    const report = await scan(DOCUMENT, [RENAME, DOMAIN], ONLY_PROPERTIES);
    expect(report.kind).toBe('word');
    expect(report.issues).toEqual([]);
    expect(summary(report.matches)).toEqual([
      property('Title'),
      property('Subject'),
      property('Author'),
      property('Keywords'),
      property('Comments'),
      property('Last modified by'),
      property('Category'),
      property('Manager'),
      property('Company'),
      property('Abstract'),
      property('Company Address'),
      property('Company Email', 'acme-pvt.example', 'nova-tech.example'),
    ]);
  });

  it('reports them in a presentation', async () => {
    const report = await scan(DECK, [RENAME], ONLY_PROPERTIES);
    expect(report.kind).toBe('powerpoint');
    expect(summary(report.matches)).toEqual([
      property('Title'),
      property('Subject'),
      property('Author'),
      property('Keywords'),
      property('Comments'),
      property('Last modified by'),
      property('Category'),
      property('Manager'),
    ]);
  });

  it('passes over all of them when document properties are switched off', async () => {
    for (const file of [WORKBOOK, DOCUMENT, DECK]) {
      const report = await scan(file, [RENAME], { documentProperties: false, linkTargets: false });
      expect(report.matches, file).toEqual([]);
    }
  });

  it('rewrites the values and leaves names, part titles and other properties alone', async () => {
    const { result, changed, after } = await apply(WORKBOOK, [RENAME], ONLY_PROPERTIES);
    expect(result.applied).toBe(11);
    expect(changed).toEqual(['customXml/item1.xml', 'docProps/app.xml', 'docProps/core.xml', 'docProps/custom.xml']);

    const core = after.get('docProps/core.xml');
    expect(core).toContain('>Nova Technologies budget</dc:title>');
    expect(core).toContain('<cp:keywords>Nova Technologies, budget</cp:keywords>');
    expect(core).toContain('<cp:contentStatus>Acme Pvt Ltd draft</cp:contentStatus>');

    const app = after.get('docProps/app.xml');
    expect(app).toContain('<Manager>R. Rao, Nova Technologies</Manager><Company>Nova Technologies</Company>');
    // The list of sheet names has to go on matching the tabs, which are never renamed.
    expect(app).toContain('<vt:lpstr>Acme Pvt Ltd</vt:lpstr>');
    expect(app).toContain('<HyperlinkBase>https://www.acme-pvt.example/Acme Pvt Ltd/</HyperlinkBase>');

    const custom = after.get('docProps/custom.xml');
    expect(custom).toContain('<property name="Client" fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2"><vt:lpwstr');
    expect(custom).toContain('>Nova Technologies</vt:lpwstr>');
    expect(custom).toContain('<property name="Acme Pvt Ltd code"');

    expect(after.get('customXml/item1.xml')).toContain('>Nova Technologies</Client_x0020_Name>');
    expect(issueMessages(result, 'left-unchanged')).toEqual([
      '"Acme Pvt Ltd" in the name of the sheet tab "Acme Pvt Ltd" was left unchanged: sheet tab names are used by formulas; rename the tab in Excel.',
    ]);
  });

  it('rewrites the data a cover page is filled from', async () => {
    const { changed, after } = await apply(DOCUMENT, [RENAME, DOMAIN], ONLY_PROPERTIES);
    expect(changed).toEqual(['customXml/item9.xml', 'docProps/app.xml', 'docProps/core.xml']);
    const item = after.get('customXml/item9.xml');
    expect(item).toContain('<Abstract>Annual review of Nova Technologies.</Abstract>');
    expect(item).toContain('<CompanyAddress>Nova Technologies, 12 MG Road, Pune</CompanyAddress>');
    expect(item).toContain('<CompanyEmail>info@nova-tech.example</CompanyEmail>');
  });
});

describe('a stored value that a bound content control shows', () => {
  const ADDRESS = 'Acme Pvt Ltd, 12 MG Road, Pune';
  const OPTIONS: EngineOptions = {
    keepAllCaps: false,
    looseTypography: false,
    notesAndComments: true,
    documentProperties: true,
    linkTargets: false,
  };

  /**
   * Stands in for the Word walker, which gives the text of bound controls the group BOUND_TEXT:
   * here every w:t of the body is a scope of that group.
   */
  const boundControls: FormatPlanner = async () => ({
    issues: [],
    jobs: [
      {
        part: 'word/document.xml',
        run(session) {
          const scanner = createScanner(session.src);
          let inText = false;
          while (scanner.next()) {
            if (scanner.kind === 'text' && inText) {
              const scope = session.scope({ kind: 'body', label: 'Body' }, { group: BOUND_TEXT });
              scope.text({ start: scanner.start, end: scanner.end, text: scanner.text() });
              scope.close();
            }
            inText = scanner.kind === 'open' && scanner.name === 'w:t';
          }
        },
      },
    ],
  });
  const planners: EnginePlanners = { word: boundControls, powerpoint: boundControls, excel: boundControls, common: commonPlanner };

  /** The document with its heading replaced by the address that its custom XML data stores. */
  const bound = (): Promise<Blob> =>
    variant(DOCUMENT, { 'word/document.xml': (xml) => xml.replace('Annual review', ADDRESS) });

  async function partText(file: Blob | null, part: string): Promise<string> {
    if (file === null) throw new Error('Nothing was written.');
    return new TextDecoder().decode(await (await openZip(file)).read(part));
  }

  it('is reported once, where the control shows it', async () => {
    const report = await scanFile(planners, await bound(), 'bound.docx', [RENAME], OPTIONS);
    const lines = summary(report.matches);
    expect(lines[0]).toBe('body | Body | Acme Pvt Ltd -> Nova Technologies | x1');
    expect(lines).not.toContain(property('Company Address'));
    // A stored value that no control shows is still a match of its own.
    expect(lines).toContain(property('Abstract'));
  });

  it('changes with the control, and stays with it', async () => {
    const written = await applyToFile(planners, await bound(), 'bound.docx', [RENAME], OPTIONS);
    expect(await partText(written.output, 'word/document.xml')).toContain('Nova Technologies, 12 MG Road, Pune');
    expect(await partText(written.output, 'customXml/item9.xml')).toContain(
      '<CompanyAddress>Nova Technologies, 12 MG Road, Pune</CompanyAddress>',
    );
    const kept = await applyToFile(planners, await bound(), 'bound.docx', [RENAME], OPTIONS, new Set([0]));
    expect(await partText(kept.output, 'word/document.xml')).toContain(ADDRESS);
    expect(await partText(kept.output, 'customXml/item9.xml')).toContain(`<CompanyAddress>${ADDRESS}</CompanyAddress>`);
  });
});

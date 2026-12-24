import { describe, expect, it } from 'vitest';
import { apply, RENAME, rule, scan, summary } from '../excel/helpers';

const WORKBOOK = 'common/properties-workbook.xlsx';
const DOCUMENT = 'common/properties-document.docx';
const DECK = 'common/properties-deck.pptx';

const DOMAIN = rule('acme-pvt.example', 'nova-tech.example');
const ONLY_LINKS = { documentProperties: false };
const LINK = 'link | Link address | acme-pvt.example -> nova-tech.example | x1';

describe('hyperlink addresses', () => {
  it('reports the address of each external link of a workbook', async () => {
    const report = await scan(WORKBOOK, [RENAME, DOMAIN], ONLY_LINKS);
    expect(summary(report.matches)).toEqual([
      LINK,
      'link | Link address | Acme Pvt Ltd -> Nova Technologies | x1',
      LINK,
    ]);
    expect(new Set(report.matches.map((match) => match.part))).toEqual(new Set(['xl/worksheets/_rels/sheet1.xml.rels']));
    expect(report.matches[0]).toMatchObject({ before: 'https://www.', after: '/about?team=Acme Pvt Ltd&ref=1' });
  });

  it('rewrites the addresses in the relationships part, and only there', async () => {
    const { result, changed, after } = await apply(WORKBOOK, [RENAME, DOMAIN], ONLY_LINKS);
    expect(result.applied).toBe(3);
    expect(changed).toEqual(['xl/worksheets/_rels/sheet1.xml.rels']);
    const rels = after.get('xl/worksheets/_rels/sheet1.xml.rels');
    expect(rels).toContain('Target="https://www.nova-tech.example/about?team=Nova Technologies&amp;ref=1" TargetMode="External"');
    expect(rels).toContain('Target="mailto:info@nova-tech.example" TargetMode="External"');
    // A link to a place in the workbook names the tab, and the tab keeps its name.
    expect(after.get('xl/worksheets/sheet2.xml')).toContain(`location="'Acme Pvt Ltd'!A1"`);
  });

  it('leaves an external target that is not a hyperlink alone', async () => {
    const { result, changed, before } = await apply(DOCUMENT, [RENAME, DOMAIN], ONLY_LINKS);
    expect(summary(result.matches)).toEqual([LINK]);
    expect(changed).toEqual(['word/_rels/document.xml.rels']);
    // The template the document is attached to: its path holds both phrases.
    expect(before.get('word/_rels/settings.xml.rels')).toContain(
      'Target="file://files.acme-pvt.example/templates/Acme Pvt Ltd.dotx" TargetMode="External"',
    );
  });

  it('escapes a quotation mark for the quotes the attribute is written in', async () => {
    const quoted = await apply(DOCUMENT, [rule('/reports/', '/"reports"/')], ONLY_LINKS);
    expect(quoted.after.get('word/_rels/document.xml.rels')).toContain(
      'Target="https://www.acme-pvt.example/&quot;reports&quot;/Acme%20Pvt%20Ltd.pdf"',
    );
    const apostrophe = await apply(DECK, [rule('investors', "investors' day")], ONLY_LINKS);
    expect(apostrophe.after.get('ppt/slides/_rels/slide1.xml.rels')).toContain(
      "Target='https://www.acme-pvt.example/investors&apos; day'",
    );
  });

  it('passes over link addresses when they are switched off', async () => {
    for (const file of [WORKBOOK, DOCUMENT, DECK]) {
      const { result, changed } = await apply(file, [RENAME, DOMAIN], { documentProperties: false, linkTargets: false });
      expect(result.matches.filter((match) => match.where.kind === 'link'), file).toEqual([]);
      expect(changed, file).toEqual([]);
    }
  });
});

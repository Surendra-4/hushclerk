import { openZip } from '@odt/zip';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyToFile, scanFile } from '../../src/core/engine';
import { ACME, DEFAULTS, fixture, fixtureWith, inContext, planners, rule, scan } from './support/engine';
import {
  expectLibraryText,
  expectOnlyTextChanged,
  expectReplacedText,
  outputPart,
  PROOF_TIMEOUT,
  prove,
  readersInstalled,
  replacedIn,
  type Proof,
  type Scenario,
} from './support/proof';

const scenarios = {
  stories: { fixture: 'word/stories.docx', rules: [ACME] },
  withoutNotes: { fixture: 'word/stories.docx', rules: [ACME], options: { notesAndComments: false } },
  graphics: { fixture: 'word/chart-smartart.docx', rules: [ACME] },
  strict: { fixture: 'word/strict.docx', rules: [ACME] },
  unusualProducer: { fixture: 'word/unusual-producer.docx', rules: [ACME] },
} satisfies Record<string, Scenario>;

let proofs: Record<keyof typeof scenarios, Proof>;

beforeAll(async () => {
  proofs = await prove(scenarios);
}, PROOF_TIMEOUT);

/** The source of one part of a file. */
async function partOf(file: Blob, part: string): Promise<string> {
  return new TextDecoder().decode(await (await openZip(file)).read(part));
}

function places(proof: Proof): string[] {
  return proof.result.matches.map((match) => `${match.part} | ${match.where.kind} | ${match.where.label}`);
}

describe('the parts of a Word document', () => {
  it('are processed in reading order, each under the name a person knows it by', () => {
    expect(places(proofs.stories)).toEqual([
      'word/document.xml | body | Body',
      'word/document.xml | body | Body',
      'word/document.xml | body | Table',
      'word/document.xml | body | Table',
      'word/header1.xml | header | Header',
      'word/header2.xml | text-box | Watermark',
      'word/header2.xml | header | Header',
      'word/footer1.xml | footer | Footer',
      'word/footnotes.xml | footnote | Footnote',
      'word/endnotes.xml | endnote | Endnote',
      'word/comments.xml | comment | Comment',
      'word/glossary/document.xml | body | Building block',
    ]);
    expect(proofs.stories.result.matches.map((match) => match.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it.skipIf(!readersInstalled)('changes a text watermark, which Word keeps in the header as an attribute of a shape', () => {
    const watermark = proofs.stories.result.matches[5];
    expect(inContext(watermark)).toBe('[Acme Pvt Ltd] & partners: "draft"');
    const header = 'word/header2.xml';
    expect(proofs.stories.before.parts[header]).toContain('Acme Pvt Ltd & partners: "draft"');
    expect(proofs.stories.after.parts[header]).toContain('Nova Technologies & partners: "draft"');
    // Written back as an attribute value: the quotation marks and the ampersand stay escaped.
    expect(outputPart(proofs.stories, header)).toContain(
      'string="Nova Technologies &amp; partners: &quot;draft&quot;"/>',
    );
  });

  it('reads a phrase through a comment mark and up to a note mark', () => {
    expect(proofs.stories.result.matches.slice(0, 2).map(inContext)).toEqual([
      'Welcome to [Acme Pvt Ltd].',
      'Every employee of [Acme Pvt Ltd] receives this handbook.',
    ]);
  });

  it('leaves the words of automatic numbering alone', async () => {
    const relationships = 'word/_rels/document.xml.rels';
    const related = await partOf(await fixture('word/stories.docx'), relationships);
    const numbering =
      '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0">' +
      '<w:lvl w:ilvl="0"><w:lvlText w:val="Acme Pvt Ltd %1"/></w:lvl></w:abstractNum></w:numbering>';
    const file = await fixtureWith('word/stories.docx', {
      [relationships]: related.replace(
        '</Relationships>',
        '<Relationship Id="rId99" Target="numbering.xml" ' +
          'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering"/></Relationships>',
      ),
      'word/numbering.xml': numbering,
    });
    const { applied, output } = await applyToFile(planners, file, 'stories.docx', [ACME], DEFAULTS);
    expect(applied).toBe(proofs.stories.result.applied);
    expect(await partOf(output ?? file, 'word/numbering.xml')).toBe(numbering);
  });

  it.skipIf(!readersInstalled)('leaves footnotes, endnotes and comments alone when they are left out', () => {
    const proof = proofs.withoutNotes;
    const skipped = ['word/footnotes.xml', 'word/endnotes.xml', 'word/comments.xml'];
    expect(places(proof)).toEqual(places(proofs.stories).filter((place) => !skipped.some((part) => place.startsWith(part))));
    expectReplacedText(proof, Object.fromEntries(skipped.map((part) => [part, proof.before.parts[part]])));
    const library = proof.before.native as Record<string, string[]>;
    expectLibraryText(proof, { ...replacedIn(library, [ACME]), comments: library.comments });
    expectOnlyTextChanged(proof);
  });

  it.skipIf(!readersInstalled)('leaves a document that reads right and differs only in its text', () => {
    const proof = proofs.stories;
    expectReplacedText(proof);
    expectLibraryText(proof);
    expectOnlyTextChanged(proof);
    for (const shown of [
      'Nova Technologies Employee Handbook',
      'Nova Technologies | Confidential',
      'Welcome to Nova Technologies.',
      'Nova Technologies, Pune',
      '© 2026 Nova Technologies All rights reserved',
      'Nova Technologies was incorporated in 1998.',
      'Contractors of Nova Technologies are covered separately.',
    ]) {
      expect(proof.pdf).toContain(shown);
    }
    expect(proof.pdf).not.toContain('Acme');
  });
});

describe('charts and SmartArt in a Word document', () => {
  it('finds a chart title, its series and category names, and each SmartArt box once', () => {
    const { matches } = proofs.graphics.result;
    expect(matches.map((match) => `${match.where.label}: ${inContext(match)}`)).toEqual([
      'Body: Revenue of [Acme Pvt Ltd] by region',
      'Chart: [Acme Pvt Ltd] revenue',
      'Chart: [Acme Pvt Ltd]',
      'Chart: [Acme Pvt Ltd] North',
      'Chart: [Acme Pvt Ltd] South',
      'Chart: [Acme Pvt Ltd] East',
      'Chart: [Acme Pvt Ltd] West',
      'Chart: [Acme Pvt Ltd] funnel',
      'Chart: [Acme Pvt Ltd]',
      'SmartArt: [Acme Pvt Ltd]',
      'SmartArt: [Acme Pvt Ltd] Support',
    ]);
    expect(new Set(matches.map((match) => match.where.kind))).toEqual(new Set(['body', 'chart', 'diagram']));
  });

  it.skipIf(!readersInstalled)('reads the charts Office 2016 added, which keep their names in another vocabulary', () => {
    const funnel = 'word/charts/chartEx1.xml';
    expect(proofs.graphics.before.parts[funnel]).toEqual([
      'Acme Pvt Ltd East',
      'Acme Pvt Ltd West',
      'Line 42',
      'Acme Pvt Ltd funnel',
      'Acme Pvt Ltd',
    ]);
    const xml = outputPart(proofs.graphics, funnel);
    expect(xml).toContain('<cx:pt idx="0">Nova Technologies East</cx:pt>');
    expect(xml).toContain('<cx:v>Nova Technologies</cx:v>');
    // The formulas and the numbers stay as they are.
    expect(xml).toContain('<cx:f>Sheet1!$A$2:$A$4</cx:f>');
    expect(xml).toContain('<cx:pt idx="0">42</cx:pt><cx:pt idx="1">17</cx:pt><cx:pt idx="2">9</cx:pt>');
  });

  it.skipIf(!readersInstalled)('changes the drawing cached for the SmartArt in step with its data', () => {
    const { before, after } = proofs.graphics;
    expect(before.parts['word/diagrams/drawing1.xml']).toEqual(['Acme Pvt Ltd', 'Sales', 'Acme Pvt Ltd Support']);
    expect(after.parts['word/diagrams/drawing1.xml']).toEqual(['Nova Technologies', 'Sales', 'Nova Technologies Support']);
  });

  it('does not take the numbers of a chart for text', async () => {
    // Both charts plot the value 42 and name a category "Line 42"; only the names are text.
    const report = await scan('word/chart-smartart.docx', [rule('42', '43')]);
    expect(report.matches.map((match) => `${match.part}: ${inContext(match)}`)).toEqual([
      'word/charts/chart1.xml: Line [42]',
      'word/charts/chartEx1.xml: Line [42]',
    ]);
  });

  it('says nothing of a data sheet for charts that have none stored with them', () => {
    expect(proofs.graphics.result.issues).toEqual([]);
  });

  it('says that the data sheet stored inside a chart keeps the old text', async () => {
    const relationships =
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" ' +
      'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/package" ' +
      'Target="../embeddings/Microsoft_Excel_Sheet1.xlsx"/></Relationships>';
    const file = await fixtureWith('word/chart-smartart.docx', {
      'word/charts/_rels/chart1.xml.rels': relationships,
      'word/embeddings/Microsoft_Excel_Sheet1.xlsx': 'a workbook the engine does not open',
    });
    const report = await scanFile(planners, file, 'chart-smartart.docx', [ACME], DEFAULTS);
    expect(report.matches).toHaveLength(proofs.graphics.result.matches.length);
    expect(report.issues).toEqual([
      {
        code: 'left-unchanged',
        severity: 'warning',
        message:
          '“Acme Pvt Ltd” in Chart data sheet was left unchanged: the data sheet stored inside the chart ' +
          "keeps the old text; edit the chart's data in Word to change it there too.",
        part: 'word/charts/chart1.xml',
      },
    ]);
    // This chart's category names were typed into it; only its series name comes from the data sheet.
    const typed = await scanFile(planners, file, 'chart-smartart.docx', [rule('North', 'Nord')], DEFAULTS);
    expect(typed.matches.map(inContext)).toEqual(['Acme Pvt Ltd [North]']);
    expect(typed.issues).toEqual([]);
  });

  it.skipIf(!readersInstalled)('leaves a document that reads right and differs only in its text', () => {
    const proof = proofs.graphics;
    expectReplacedText(proof);
    expectOnlyTextChanged(proof, ['word/diagrams/drawing1.xml']);
    for (const shown of ['Nova Technologies revenue', 'Nova Technologies North', 'Nova Technologies Support', 'Line 42']) {
      expect(proof.pdf).toContain(shown);
    }
    expect(proof.pdf).not.toContain('Acme');
  });
});

describe('files from other producers', () => {
  it.skipIf(!readersInstalled)('reads a document in ISO Strict namespaces', () => {
    const proof = proofs.strict;
    expect(places(proof)).toEqual([
      'word/document.xml | body | Body',
      'word/document.xml | body | Table',
      'word/header1.xml | header | Header',
      'word/footnotes.xml | footnote | Footnote',
    ]);
    expectReplacedText(proof);
    expectOnlyTextChanged(proof);
    expect(proof.pdf).toContain('Nova Technologies files in ISO Strict format.');
    expect(proof.pdf).toContain('Nova Technologies adopted the format in 2024.');
    expect(proof.pdf).not.toContain('Acme');
  });

  it.skipIf(!readersInstalled)('finds the main document by its relationship and its elements by namespace, whatever they are called', () => {
    const proof = proofs.unusualProducer;
    expect(places(proof)).toEqual([
      'word/document2.xml | body | Body',
      'word/document2.xml | body | Table',
      'word/header1.xml | header | Header',
    ]);
    expectReplacedText(proof);
    expectLibraryText(proof);
    expectOnlyTextChanged(proof);
    expect(proof.pdf).toContain('Nova Technologies exported this file from its records system.');
    expect(proof.pdf).not.toContain('Acme');
  });

  it('reports a package that names no main document as damaged', async () => {
    const empty = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>';
    const file = await fixtureWith('word/split-runs.docx', { '_rels/.rels': empty });
    const report = await scanFile(planners, file, 'split-runs.docx', [ACME], DEFAULTS);
    expect(report.matches).toEqual([]);
    expect(report.issues.map((issue) => issue.code)).toEqual(['damaged']);
  });
});

describe('a document with a damaged part', () => {
  it('still has its body processed when its relationships cannot be read, and says what was left out', async () => {
    const file = await fixtureWith('word/stories.docx', { 'word/_rels/document.xml.rels': '<Relationships' });
    const report = await scanFile(planners, file, 'stories.docx', [ACME], DEFAULTS);
    expect(report.matches.map((match) => `${match.part} | ${match.where.label}`)).toEqual([
      'word/document.xml | Body',
      'word/document.xml | Body',
      'word/document.xml | Table',
      'word/document.xml | Table',
    ]);
    expect(report.issues.map((issue) => [issue.code, issue.part])).toEqual([
      ['part-unreadable', 'word/_rels/document.xml.rels'],
    ]);
  });

  it('loses only a header that is not well-formed', async () => {
    const file = await fixtureWith('word/stories.docx', { 'word/header2.xml': '<w:hdr' });
    const report = await scanFile(planners, file, 'stories.docx', [ACME], DEFAULTS);
    expect(report.matches).toHaveLength(10);
    expect(report.matches.map((match) => match.part)).not.toContain('word/header2.xml');
    expect(report.issues.map((issue) => [issue.code, issue.part])).toEqual([['part-unreadable', 'word/header2.xml']]);
  });
});

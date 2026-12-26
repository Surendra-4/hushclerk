import { beforeAll, describe, expect, it } from 'vitest';
import { scanFile } from '../../src/core/engine';
import {
  ACME,
  DEFAULTS,
  fixtureWith,
  fixtureWithCorruptEntry,
  GLOBEX,
  inContext,
  planners,
  rule,
  scan,
} from '../word/support/engine';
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
} from '../word/support/proof';

/** The phrase with any white space between its words: a space or a line break. */
const ACME_SPACED = rule('Acme\\s+Pvt\\s+Ltd', 'Nova Technologies', { regex: true });

const scenarios = {
  text: { fixture: 'powerpoint/text.pptx', rules: [ACME, GLOBEX] },
  lineBreaks: { fixture: 'powerpoint/text.pptx', rules: [ACME_SPACED] },
  structure: { fixture: 'powerpoint/structure.pptx', rules: [ACME] },
  withoutNotes: { fixture: 'powerpoint/structure.pptx', rules: [ACME], options: { notesAndComments: false } },
  graphics: { fixture: 'powerpoint/chart-smartart.pptx', rules: [ACME] },
  strict: { fixture: 'powerpoint/strict.pptx', rules: [ACME] },
  unusualProducer: { fixture: 'powerpoint/unusual-producer.pptx', rules: [ACME] },
} satisfies Record<string, Scenario>;

let proofs: Record<keyof typeof scenarios, Proof>;

beforeAll(async () => {
  proofs = await prove(scenarios);
}, PROOF_TIMEOUT);

function places(proof: Proof): string[] {
  return proof.result.matches.map((match) => `${match.part} | ${match.where.kind} | ${match.where.label}`);
}

describe('text on slides', () => {
  it('is found across runs, in table cells, in grouped shapes and in fields', () => {
    const { matches } = proofs.text.result;
    expect(matches.map((match) => `${match.where.label}: ${inContext(match)}`)).toEqual([
      'Slide 1: [Acme Pvt Ltd] Annual Review',
      'Slide 1: Prepared by [Acme Pvt Ltd] for the board',
      'Slide 2: Offices of [Acme Pvt Ltd]',
      'Slide 2: [Acme Pvt Ltd]',
      'Slide 2: [Acme Pvt Ltd]',
      'Slide 3: North: [Acme Pvt Ltd]',
      'Slide 3: South: [Acme Pvt Ltd]',
      'Slide 3: Margin of [Acme Pvt Ltd]: ',
      'Slide 3: [Acme Pvt Ltd] Pune office',
      'Slide 3: Checked: [Acme Pvt Ltd]',
    ]);
    expect(new Set(matches.map((match) => match.where.kind))).toEqual(new Set(['slide']));
  });

  it('calls a match mixed only when the runs it covers look different', () => {
    const mixed = proofs.text.result.matches.filter((match) => match.mixedFormatting).map(inContext);
    // Not a field followed by a run in the same formatting, nor runs that differ in language and spelling flags.
    expect(mixed).toEqual([
      '[Acme Pvt Ltd] Annual Review',
      'Prepared by [Acme Pvt Ltd] for the board',
      '[Acme Pvt Ltd]',
      'North: [Acme Pvt Ltd]',
    ]);
  });

  it('keeps runs, fields and line breaks, and adds no xml:space, which DrawingML does not have', () => {
    const table = outputPart(proofs.text, 'ppt/slides/slide2.xml');
    expect(table).toContain(
      '<a:rPr lang="en-US"/><a:t>Nova Technologies</a:t></a:fld><a:r><a:rPr lang="en-US"/><a:t></a:t></a:r>',
    );
    const shapes = outputPart(proofs.text, 'ppt/slides/slide3.xml');
    expect(shapes).toContain('<a:t>Nova Technologies</a:t></a:r><a:br><a:rPr lang="en-US"/></a:br>');
    expect(shapes).toContain('<a:t>Acme</a:t></a:r><a:br/>');
    const title = outputPart(proofs.text, 'ppt/slides/slide1.xml');
    expect(title).toContain('<a:rPr lang="en-US" b="1"/><a:t>Nova Technologies</a:t></a:r><a:r><a:rPr lang="en-US"/><a:t> Annual Review</a:t>');
    expect(title + table + shapes).not.toContain('xml:space');
  });

  it.skipIf(!readersInstalled)('does not match across an equation', () => {
    const { result, after } = proofs.text;
    expect(result.matches.filter((match) => match.rule === 1)).toEqual([]);
    expect(after.parts['ppt/slides/slide3.xml']).toContain('Globex\uFFFC Corporation');
  });

  it('matches across a line break and takes it out with the phrase', () => {
    const { result } = proofs.lineBreaks;
    expect(result.matches).toHaveLength(11);
    expect(result.matches.map((match) => match.found)).toContain('Acme\nPvt Ltd');
    const shapes = outputPart(proofs.lineBreaks, 'ppt/slides/slide3.xml');
    expect(shapes).not.toContain('<a:br/>');
    expect(shapes).toContain('<a:br><a:rPr lang="en-US"/></a:br>');
  });

  it.skipIf(!readersInstalled)('leaves presentations that read right and differ only in text and swallowed line breaks', () => {
    for (const proof of [proofs.text, proofs.lineBreaks]) {
      expectReplacedText(proof);
      expectLibraryText(proof);
      expectOnlyTextChanged(proof);
    }
    for (const shown of [
      'Nova Technologies Annual Review',
      'Prepared by Nova Technologies for the board',
      'Offices of Nova Technologies',
      'North: Nova Technologies',
      'South: Nova Technologies',
      'Nova Technologies Pune office',
    ]) {
      expect(proofs.text.pdf).toContain(shown);
    }
    expect(proofs.lineBreaks.pdf).not.toContain('Acme');
  });
});

describe('the parts of a presentation', () => {
  it.skipIf(!readersInstalled)('are processed in the order of the show, not of the file names', () => {
    expect(places(proofs.structure)).toEqual([
      'ppt/slides/slide3.xml | slide | Slide 1',
      'ppt/notesSlides/notesSlide2.xml | notes | Slide 1 notes',
      'ppt/slides/slide1.xml | slide | Slide 2',
      'ppt/notesSlides/notesSlide1.xml | notes | Slide 2 notes',
      'ppt/slides/slide2.xml | slide | Slide 3',
      'ppt/comments/comment1.xml | comment | Slide 2 comment',
      'ppt/comments/modernComment_101_0.xml | comment | Slide 3 comment',
      'ppt/comments/modernComment_101_0.xml | comment | Slide 3 comment',
      'ppt/slideLayouts/slideLayout6.xml | layout | Layout: Title Only',
      'ppt/slideMasters/slideMaster1.xml | master | Master',
      'ppt/notesMasters/notesMaster1.xml | master | Notes master',
    ]);
    expect(proofs.structure.result.matches[0].before).toBe('First in the show: ');
  });

  it('writes an old-style comment back as escaped plain text', () => {
    expect(outputPart(proofs.structure, 'ppt/comments/comment1.xml')).toContain(
      '<p:text>Is Nova Technologies still the client &amp; sponsor?</p:text>',
    );
  });

  it.skipIf(!readersInstalled)('leaves speaker notes and comments alone when they are left out', () => {
    const proof = proofs.withoutNotes;
    const skipped = [
      'ppt/notesSlides/notesSlide1.xml',
      'ppt/notesSlides/notesSlide2.xml',
      'ppt/comments/comment1.xml',
      'ppt/comments/modernComment_101_0.xml',
    ];
    expect(places(proof)).toEqual(places(proofs.structure).filter((place) => !skipped.some((part) => place.startsWith(part))));
    expectReplacedText(proof, Object.fromEntries(skipped.map((part) => [part, proof.before.parts[part]])));
    const library = proof.before.native as Record<string, unknown>;
    expectLibraryText(proof, { ...replacedIn(library, [ACME]), notes: library.notes });
    expectOnlyTextChanged(proof);
  });

  it.skipIf(!readersInstalled)('leaves a presentation that reads right, shows its slides in order and differs only in its text', () => {
    const proof = proofs.structure;
    expectReplacedText(proof);
    expectLibraryText(proof);
    expectOnlyTextChanged(proof);
    const shown = [
      'First in the show: Nova Technologies',
      'Second in the show: Nova Technologies',
      'Third in the show: Nova Technologies',
      'Open with the Nova Technologies story.',
      'Remind the room that Nova Technologies pays.',
    ];
    const positions = shown.map((text) => proof.pdf.indexOf(text));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions[0]).toBeGreaterThanOrEqual(0);
    expect(proof.pdf).toContain('Layout of Nova Technologies');
    expect(proof.pdf).toContain('© Nova Technologies');
    expect(proof.pdf).not.toContain('Acme');
  });
});

describe('a presentation with a damaged part', () => {
  const baseline = (): string[] => places(proofs.structure);

  it('loses only the master when the master is not well-formed, and still finds its layouts', async () => {
    const master = 'ppt/slideMasters/slideMaster1.xml';
    const file = await fixtureWith('powerpoint/structure.pptx', { [master]: '<p:sldMaster' });
    const report = await scanFile(planners, file, 'structure.pptx', [ACME], DEFAULTS);
    expect(report.kind).toBe('powerpoint');
    expect(report.matches.map((match) => `${match.part} | ${match.where.kind} | ${match.where.label}`)).toEqual(
      baseline().filter((place) => !place.startsWith(master)),
    );
    expect(report.issues.map((issue) => [issue.code, issue.part])).toEqual([['part-unreadable', master]]);
  });

  it('loses only the master when the master cannot be read from the zip at all', async () => {
    const master = 'ppt/slideMasters/slideMaster1.xml';
    const file = await fixtureWithCorruptEntry('powerpoint/structure.pptx', master);
    const report = await scanFile(planners, file, 'structure.pptx', [ACME], DEFAULTS);
    expect(report.kind).toBe('powerpoint');
    expect(report.matches.map((match) => `${match.part} | ${match.where.kind} | ${match.where.label}`)).toEqual(
      baseline().filter((place) => !place.startsWith(master)),
    );
    expect(report.issues.map((issue) => [issue.code, issue.part])).toEqual([['part-unreadable', master]]);
  });

  it('loses only the SmartArt when its data cannot be read from the zip', async () => {
    const data = 'ppt/diagrams/data1.xml';
    const file = await fixtureWithCorruptEntry('powerpoint/chart-smartart.pptx', data);
    const report = await scanFile(planners, file, 'chart-smartart.pptx', [ACME], DEFAULTS);
    expect(report.matches.map((match) => match.where.label)).toEqual([
      'Slide 1',
      'Slide 1 chart',
      'Slide 1 chart',
      'Slide 1 chart',
      'Slide 1 chart',
    ]);
    // The chart is reported too, for the data sheet stored inside it; that has nothing to do with the damage.
    expect(report.issues.map((issue) => [issue.code, issue.part])).toEqual([
      ['left-unchanged', 'ppt/charts/chart1.xml'],
      ['part-unreadable', data],
    ]);
  });

  it('still processes a slide whose relationships cannot be read, and says its notes and comments were left out', async () => {
    const rels = 'ppt/slides/_rels/slide1.xml.rels';
    const file = await fixtureWith('powerpoint/structure.pptx', { [rels]: '<Relationships' });
    const report = await scanFile(planners, file, 'structure.pptx', [ACME], DEFAULTS);
    const hangingOff = ['ppt/notesSlides/notesSlide1.xml', 'ppt/comments/comment1.xml'];
    expect(report.matches.map((match) => `${match.part} | ${match.where.kind} | ${match.where.label}`)).toEqual(
      baseline().filter((place) => !hangingOff.some((part) => place.startsWith(part))),
    );
    expect(report.issues.map((issue) => [issue.code, issue.part])).toEqual([['part-unreadable', rels]]);
  });
});

describe('charts and SmartArt on slides', () => {
  it('finds a chart title, its series and category names, and each SmartArt box once, under their slide', () => {
    expect(proofs.graphics.result.matches.map((match) => `${match.where.label}: ${inContext(match)}`)).toEqual([
      'Slide 1: Revenue of [Acme Pvt Ltd]',
      'Slide 1 chart: [Acme Pvt Ltd] by region',
      'Slide 1 chart: [Acme Pvt Ltd]',
      'Slide 1 chart: [Acme Pvt Ltd] North',
      'Slide 1 chart: [Acme Pvt Ltd] South',
      'Slide 2 SmartArt: [Acme Pvt Ltd]',
      'Slide 2 SmartArt: [Acme Pvt Ltd] Support',
    ]);
  });

  it('does not take the numbers of a chart for text', async () => {
    const report = await scan('powerpoint/chart-smartart.pptx', [rule('42', '43')]);
    expect(report.matches.map(inContext)).toEqual(['Line [42]']);
  });

  it('says, once for the chart, that the data sheet stored inside it keeps the old text', () => {
    const { result, input, output } = proofs.graphics;
    // Three of the names the chart took from its data sheet match; the chart is still reported once.
    expect(result.issues).toEqual([
      {
        code: 'left-unchanged',
        severity: 'warning',
        message:
          '“Acme Pvt Ltd” in Slide 1 chart data sheet was left unchanged: the data sheet stored inside the chart ' +
          "keeps the old text; edit the chart's data in PowerPoint to change it there too.",
        part: 'ppt/charts/chart1.xml',
      },
    ]);
    const workbook = 'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx';
    expect(output.get(workbook)).toEqual(input.get(workbook));
  });

  it('says nothing of the data sheet when a rule matches only what was typed into the chart', async () => {
    const report = await scan('powerpoint/chart-smartart.pptx', [rule('by region', 'per region')]);
    expect(report.matches.map((match) => `${match.where.label}: ${inContext(match)}`)).toEqual([
      'Slide 1 chart: Acme Pvt Ltd [by region]',
    ]);
    expect(report.issues).toEqual([]);
  });

  it('does not report the data sheet for a rule that would only match from one name into the next', async () => {
    // The series is named "Acme Pvt Ltd" and the first category "Acme Pvt Ltd North".
    const report = await scan('powerpoint/chart-smartart.pptx', [rule('Ltd\\s*Acme', 'x', { regex: true })]);
    expect(report.matches).toEqual([]);
    expect(report.issues).toEqual([]);
  });

  it.skipIf(!readersInstalled)('leaves a presentation that reads right and differs only in its text', () => {
    const proof = proofs.graphics;
    expectReplacedText(proof);
    expectLibraryText(proof);
    expectOnlyTextChanged(proof, ['ppt/diagrams/drawing1.xml']);
    for (const shown of [
      'Revenue of Nova Technologies',
      'Nova Technologies by region',
      'Nova Technologies North',
      'Nova Technologies South',
      'Nova Technologies Support',
    ]) {
      expect(proof.pdf).toContain(shown);
    }
    expect(proof.pdf).not.toContain('Acme');
  });
});

describe('presentations from other producers', () => {
  const expected = [
    'ppt/slides/slide1.xml | slide | Slide 1',
    'ppt/slides/slide1.xml | slide | Slide 1',
    'ppt/notesSlides/notesSlide1.xml | notes | Slide 1 notes',
    'ppt/slides/slide2.xml | slide | Slide 2',
  ];

  it.skipIf(!readersInstalled)('reads a presentation in ISO Strict namespaces', () => {
    const proof = proofs.strict;
    expect(places(proof)).toEqual(expected);
    expectReplacedText(proof);
    expectOnlyTextChanged(proof);
    expect(proof.pdf).toContain('Strict edition of Nova Technologies');
    expect(proof.pdf).toContain('Thank Nova Technologies first.');
    expect(proof.pdf).not.toContain('Acme');
  });

  it.skipIf(!readersInstalled)('finds elements by namespace, whatever prefixes the producer chose', () => {
    const proof = proofs.unusualProducer;
    expect(places(proof)).toEqual(expected);
    expectReplacedText(proof);
    expectLibraryText(proof);
    expectOnlyTextChanged(proof);
    expect(proof.pdf).toContain('Export of Nova Technologies');
    expect(proof.pdf).toContain('Thank Nova Technologies first.');
    expect(proof.pdf).not.toContain('Acme');
  });
});

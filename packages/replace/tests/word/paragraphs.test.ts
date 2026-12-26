import { beforeAll, describe, expect, it } from 'vitest';
import { apply as wholeApply, scan as wholeScan } from '../../src/index';
import { ACME, fixture, GLOBEX, inContext, readPart, rule, scan } from './support/engine';
import {
  expectLibraryText,
  expectOnlyTextChanged,
  expectReplacedText,
  outputPart,
  PROOF_TIMEOUT,
  prove,
  readersInstalled,
  type Proof,
  type Scenario,
} from './support/proof';

const ROLLS = rule('Rolls-Royce', 'Bentley');
/** The phrase with any white space between its words: a space, a tab or a line break. */
const ACME_SPACED = rule('Acme\\s+Pvt\\s+Ltd', 'Nova Technologies', { regex: true });

const DOCUMENT = 'word/document.xml';

const scenarios = {
  splitRuns: { fixture: 'word/split-runs.docx', rules: [ACME] },
  characters: { fixture: 'word/inline-characters.docx', rules: [ACME, ROLLS] },
  whiteSpace: { fixture: 'word/inline-characters.docx', rules: [ACME_SPACED] },
  interruptions: { fixture: 'word/interruptions.docx', rules: [GLOBEX] },
  revisions: { fixture: 'word/revisions-links-fields.docx', rules: [ACME, GLOBEX] },
  textBoxes: { fixture: 'word/text-boxes.docx', rules: [ACME, GLOBEX] },
  boundControls: { fixture: 'word/bound-controls.docx', rules: [GLOBEX] },
} satisfies Record<string, Scenario>;

let proofs: Record<keyof typeof scenarios, Proof>;

beforeAll(async () => {
  proofs = await prove(scenarios);
}, PROOF_TIMEOUT);

function count(text: string, piece: string): number {
  return text.split(piece).length - 1;
}

describe('a phrase split across runs', () => {
  it('is found whatever splits it: formatting, spelling marks, bookmarks, page-break marks, revision ids', () => {
    const { matches } = proofs.splitRuns.result;
    expect(matches.map(inContext)).toEqual([
      '[Acme Pvt Ltd] was founded in 1998.',
      '[Acme Pvt Ltd] makes industrial fasteners.',
      'Our partner [Acme Pvt Ltd] ships worldwide.',
      'Contact [Acme Pvt Ltd] today.',
      'Write to [Acme Pvt Ltd] for a quote.',
      'Invoices from [Acme Pvt Ltd] are due in 30 days.',
      'Signed for [Acme Pvt Ltd] by the director.',
      'The seal of [Acme Pvt Ltd] is kept in the safe.',
      '[Acme Pvt Ltd] hired forty people.',
      '[Acme Pvt Ltd] and only Acme Pvt Ltd may use the logo.',
      'Acme Pvt Ltd and only [Acme Pvt Ltd] may use the logo.',
      'Staff of [Acme Pvt Ltd] may edit this line.',
      'Proofed as [Acme Pvt Ltd] in two languages.',
      'Thank you, [Acme Pvt Ltd]',
    ]);
    expect(new Set(matches.map((match) => match.where.label))).toEqual(new Set(['Body']));
  });

  it('calls a match mixed only when the runs it covers look different', () => {
    const mixed = proofs.splitRuns.result.matches.filter((match) => match.mixedFormatting).map(inContext);
    // Not the runs split by a spelling mark, a bookmark, a page-break mark, a revision id or a language.
    expect(mixed).toEqual([
      '[Acme Pvt Ltd] makes industrial fasteners.',
      'Our partner [Acme Pvt Ltd] ships worldwide.',
      'Contact [Acme Pvt Ltd] today.',
      'Acme Pvt Ltd and only [Acme Pvt Ltd] may use the logo.',
      'Thank you, [Acme Pvt Ltd]',
    ]);
  });

  it('writes the replacement into the first run and keeps every run and its formatting', () => {
    const xml = outputPart(proofs.splitRuns, DOCUMENT);
    expect(xml).toContain(
      '<w:r><w:rPr><w:b/></w:rPr><w:t>Nova Technologies</w:t></w:r>' +
        '<w:r><w:t xml:space="preserve"> makes industrial fasteners.</w:t></w:r>',
    );
    expect(xml).toContain(
      '<w:r><w:rPr><w:color w:val="C00000"/></w:rPr><w:t>Nova Technologies</w:t></w:r>' +
        '<w:r><w:rPr><w:sz w:val="32"/></w:rPr><w:t></w:t></w:r>',
    );
    expect(xml).toContain('<w:proofErr w:type="spellStart"/><w:r><w:t></w:t></w:r><w:proofErr w:type="spellEnd"/>');
  });

  it.skipIf(!readersInstalled)('leaves a document that reads right and differs only in its text', () => {
    expectReplacedText(proofs.splitRuns);
    expectLibraryText(proofs.splitRuns);
    expectOnlyTextChanged(proofs.splitRuns);
    expect(proofs.splitRuns.pdf).toContain('Our partner Nova Technologies ships worldwide.');
    expect(proofs.splitRuns.pdf).toContain('Thank you, Nova Technologies');
    expect(proofs.splitRuns.pdf).not.toContain('Acme');
  });
});

describe('characters stored as elements', () => {
  it('keeps a tab, a line break and a soft hyphen that lie outside the match', () => {
    const { result } = proofs.characters;
    expect(result.matches.map(inContext)).toEqual([
      'Supplier: [Acme Pvt Ltd]',
      '[Acme Pvt Ltd] 12 Harbour Road',
      '[Rolls-Royce] engines',
      '[Acme Pvt Ltd] uses industrial glue.',
    ]);
    const xml = outputPart(proofs.characters, DOCUMENT);
    expect(count(xml, '<w:tab/>')).toBe(2);
    expect(count(xml, '<w:br/>')).toBe(2);
    expect(xml).toContain('<w:t>Nova Technologies</w:t><w:br/><w:t>12 Harbour Road</w:t>');
  });

  it('reads a no-break hyphen as a hyphen and a soft hyphen as nothing, and removes the ones a match covers', () => {
    const xml = outputPart(proofs.characters, DOCUMENT);
    expect(xml).toContain('<w:r><w:t>Bentley</w:t><w:t xml:space="preserve"> engines</w:t></w:r>');
    expect(xml).toContain(
      '<w:r><w:t>Nova Technologies</w:t><w:t xml:space="preserve"> uses indus</w:t><w:softHyphen/><w:t>trial glue.</w:t></w:r>',
    );
  });

  it.skipIf(!readersInstalled)('does not take a tab stop for a tab character', () => {
    // The first paragraph defines a tab stop before any text; only the tab in its run is part of the text.
    expect(proofs.whiteSpace.result.matches[0].before).toBe('Supplier: ');
  });

  it('matches across a tab and across line breaks, and takes them out with the phrase', () => {
    const { result } = proofs.whiteSpace;
    expect(result.matches.map((match) => match.found)).toEqual([
      'Acme Pvt Ltd',
      'Acme\tPvt Ltd',
      'Acme Pvt\nLtd',
      'Acme Pvt Ltd',
      'Acme\nPvt\nLtd',
      'Acme Pvt Ltd',
    ]);
    const xml = outputPart(proofs.whiteSpace, DOCUMENT);
    expect(count(xml, '<w:tab/>')).toBe(1);
    expect(count(xml, '<w:br/>')).toBe(1);
    expect(xml).not.toContain('<w:cr/>');
    expect(xml).not.toContain('textWrapping');
    expect(xml).toContain('<w:r><w:t>Nova Technologies</w:t><w:t></w:t></w:r>');
  });

  it.skipIf(!readersInstalled)('leaves documents that read right and differ only in text and swallowed characters', () => {
    for (const proof of [proofs.characters, proofs.whiteSpace]) {
      expectReplacedText(proof);
      expectLibraryText(proof);
      expectOnlyTextChanged(proof);
    }
    expect(proofs.characters.pdf).toContain('Supplier: Nova Technologies');
    expect(proofs.characters.pdf).toContain('Bentley engines');
    expect(proofs.whiteSpace.pdf).toContain('Nova Technologies 12 Harbour Road');
    expect(proofs.whiteSpace.pdf).not.toContain('Acme');
  });
});

describe('things a match may not cross', () => {
  it('finds the phrase only where nothing interrupts it', () => {
    const { matches } = proofs.interruptions.result;
    expect(matches.map((match) => [match.where.label, inContext(match)])).toEqual([
      ['Body', '[Globex Corporation] owns the building.'],
      ['Footnote', ' [Globex Corporation] holds the lease.'],
    ]);
  });

  it.skipIf(!readersInstalled)('leaves the text around a picture, a note mark, a symbol, an equation and a page break alone', () => {
    const { before, after } = proofs.interruptions;
    expect(after.parts[DOCUMENT].slice(1)).toEqual(before.parts[DOCUMENT].slice(1));
    expect(after.parts[DOCUMENT].slice(1, 5)).toEqual(Array(4).fill('Globex\uFFFC Corporation'));
    expect(outputPart(proofs.interruptions, DOCUMENT)).toContain('<m:t>Globex Corporation</m:t>');
  });

  it.skipIf(!readersInstalled)('leaves a document that reads right and differs only in its text', () => {
    const proof = proofs.interruptions;
    expectReplacedText(proof);
    // python-docx reads straight through a picture or a note mark, so its paragraphs look matchable.
    const library = structuredClone(proof.before.native) as { body: string[] };
    library.body[0] = 'Initech Corporation owns the building.';
    expectLibraryText(proof, library);
    expectOnlyTextChanged(proof);
    expect(proof.pdf).toContain('Initech Corporation owns the building.');
    expect(proof.pdf).toContain('Initech Corporation holds the lease.');
    expect(count(proof.pdf, 'Globex')).toBeGreaterThanOrEqual(8);
  });

  it('lets white space in a rule cross a line break but not a page or column break', async () => {
    // A literal rule cannot tell a break that cuts the text from one that is a character of it.
    const spaced = rule('Globex\\s+Corporation', 'Initech Corporation', { regex: true });
    const report = await scan('word/interruptions.docx', [spaced]);
    expect(report.matches.map(inContext)).toEqual([
      '[Globex Corporation] owns the building.',
      ' [Globex Corporation] holds the lease.',
    ]);
  });

  it('does not look in footnotes when notes are left out', async () => {
    const report = await scan('word/interruptions.docx', [GLOBEX], { notesAndComments: false });
    expect(report.matches.map((match) => match.part)).toEqual([DOCUMENT]);
  });
});

describe('tracked changes, links, content controls and fields', () => {
  it('reads through insertions, hyperlinks, content controls, smart tags and field results', () => {
    expect(proofs.revisions.result.matches.map(inContext)).toEqual([
      '[Acme Pvt Ltd] signed the lease.',
      '[Acme Pvt Ltd] agreed to the terms.',
      '[Acme Pvt Ltd] kept its name.',
      'Landlord: [Acme Pvt Ltd]',
      '[Acme Pvt Ltd] moved in.',
      '[Globex Corporation] still owns the car park.',
      'See [Acme Pvt Ltd] online.',
      '[Acme Pvt Ltd] is described above.',
      'Client: [Acme Pvt Ltd]',
      'Notice: [Acme Pvt Ltd] reserves all rights.',
      'Portal: [Acme Pvt Ltd] portal',
      'Help desk: [Acme Pvt Ltd] help desk',
      '[Acme Pvt Ltd] is tagged as a place.',
      '[Acme Pvt Ltd] reads left to right.',
      '[Acme Pvt Ltd] has a reading aid.',
    ]);
  });

  it('does not touch deleted text, moved-away text, field codes or phonetic guides', () => {
    const xml = outputPart(proofs.revisions, DOCUMENT);
    expect(xml).toContain('<w:delText xml:space="preserve">Holdings </w:delText>');
    expect(xml).toContain('<w:delText>Globex Corporation</w:delText>');
    expect(xml).toContain('<w:t>Globex Corporation moved out.</w:t>');
    expect(xml).toContain('<w:rt><w:r><w:t>Globex Corporation</w:t></w:r></w:rt>');
    expect(xml).toContain('HYPERLINK "https://example.com/help?company=Acme Pvt Ltd"');
    expect(xml).toContain('w:instr=" HYPERLINK &quot;https://example.com/Acme Pvt Ltd&quot; "');
  });

  it.skipIf(!readersInstalled)('leaves a document that reads right and differs only in its text', () => {
    const proof = proofs.revisions;
    expectReplacedText(proof);
    expectOnlyTextChanged(proof);
    for (const shown of [
      'Nova Technologies signed the lease.',
      'See Nova Technologies online.',
      'Client: Nova Technologies',
      'Notice: Nova Technologies reserves all rights.',
      'Portal: Nova Technologies portal',
      'Help desk: Nova Technologies help desk',
      'Nova Technologies reads left to right.',
    ]) {
      expect(proof.pdf).toContain(shown);
    }
    expect(proof.pdf).not.toContain('Acme');
  });
});

describe('text boxes', () => {
  it('reports the text of a box once, though Word stores it twice', () => {
    const { matches } = proofs.textBoxes.result;
    expect(matches.map(inContext)).toEqual([
      '[Acme Pvt Ltd]',
      'Legacy box: [Acme Pvt Ltd]',
      'Modern box: [Acme Pvt Ltd]',
      'Left: [Acme Pvt Ltd]',
      'Right: [Acme Pvt Ltd]',
      'Welcome to [Acme Pvt Ltd]',
      'Boxed in a cell: [Acme Pvt Ltd]',
    ]);
    expect(matches.map((match) => `${match.where.kind}: ${match.where.label}`)).toEqual([
      'text-box: Text box',
      'text-box: Text box',
      'text-box: Text box',
      'text-box: Text box',
      'text-box: Text box',
      'text-box: WordArt',
      'text-box: Text box',
    ]);
    expect(proofs.textBoxes.result.applied).toBe(7);
  });

  it.skipIf(!readersInstalled)('changes both stored copies, and does not join the text on either side of a box', () => {
    const { before, after } = proofs.textBoxes;
    expect(count(before.parts[DOCUMENT].join('\n'), 'Acme Pvt Ltd')).toBe(11);
    expect(count(after.parts[DOCUMENT].join('\n'), 'Nova Technologies')).toBe(11);
    expect(after.parts[DOCUMENT][0]).toBe('Globex\uFFFC Corporation');
  });

  it.skipIf(!readersInstalled)('changes WordArt of the old kind, whose text is an attribute, and nothing around it', () => {
    const { result, after } = proofs.textBoxes;
    expect(outputPart(proofs.textBoxes, DOCUMENT)).toContain(
      '<v:textpath style="font-family:&quot;Arial Black&quot;;font-size:20pt;v-text-kern:t" trim="t" fitpath="t" ' +
        'string="Welcome to Nova Technologies"/>',
    );
    // The sentence the WordArt sits in is not joined across it.
    expect(result.matches.filter((match) => match.rule === 1)).toEqual([]);
    expect(count(after.parts[DOCUMENT].join('\n'), 'Globex\uFFFC Corporation')).toBe(2);
  });

  it.skipIf(!readersInstalled)('leaves a document that reads right and differs only in its text', () => {
    const proof = proofs.textBoxes;
    expectReplacedText(proof);
    expectOnlyTextChanged(proof);
    for (const shown of [
      'Legacy box: Nova Technologies',
      'Modern box: Nova Technologies',
      'Left: Nova Technologies',
      'Right: Nova Technologies',
      'Boxed in a cell: Nova Technologies',
    ]) {
      expect(proof.pdf).toContain(shown);
    }
    expect(proof.pdf).not.toContain('Acme');
  });
});

describe('content controls bound to stored data', () => {
  const name = 'bound-controls.docx';
  const STORE = 'customXml/item1.xml';

  it('are left alone and reported when document properties are left out: a reader would refill them', () => {
    const { result } = proofs.boundControls;
    expect(result.matches.map(inContext)).toEqual(['[Globex Corporation] is typed here as ordinary text.']);
    expect(result.issues.map((issue) => [issue.code, issue.part])).toEqual([
      ['left-unchanged', DOCUMENT],
      ['left-unchanged', DOCUMENT],
    ]);
    expect(result.issues[0].message).toContain('“Globex Corporation” in Body was left unchanged');
  });

  it('are one match each with document properties included: the stored value is not a match of its own', async () => {
    const report = await wholeScan(await fixture(`word/${name}`), name, [GLOBEX]);
    expect(report.matches.map((match) => `${match.part} | ${match.where.label} | ${inContext(match)}`)).toEqual([
      'word/document.xml | Body | [Globex Corporation] annual report',
      'word/document.xml | Body | [Globex Corporation]',
      'word/document.xml | Body | [Globex Corporation] is typed here as ordinary text.',
    ]);
    expect(report.issues).toEqual([]);
  });

  it('change together with the values they show', async () => {
    const result = await wholeApply(await fixture(`word/${name}`), name, [GLOBEX]);
    expect(result.applied).toBe(3);
    expect(await readPart(result.output, STORE)).toContain(
      '<name>Initech Corporation</name><report>Initech Corporation annual report</report>',
    );
    expect(await readPart(result.output, DOCUMENT)).not.toContain('Globex');
  });

  it('keep both their text and their stored value when their match is left out', async () => {
    const inline = 1;
    const result = await wholeApply(await fixture(`word/${name}`), name, [GLOBEX], undefined, new Set([inline]));
    expect(result.applied).toBe(2);
    expect(await readPart(result.output, STORE)).toContain(
      '<name>Globex Corporation</name><report>Initech Corporation annual report</report>',
    );
    const body = await readPart(result.output, DOCUMENT);
    expect(body).toContain('<w:sdtContent><w:r><w:t>Globex Corporation</w:t></w:r></w:sdtContent>');
    expect(count(body, 'Globex')).toBe(1);
  });

  it.skipIf(!readersInstalled)('leaves a document that reads right and differs only in its text', () => {
    const proof = proofs.boundControls;
    const [title, preparedFor] = proof.before.parts[DOCUMENT];
    expectReplacedText(proof, { [DOCUMENT]: [title, preparedFor, 'Initech Corporation is typed here as ordinary text.'] });
    expectOnlyTextChanged(proof);
    expect(proof.pdf).toContain('Prepared for Globex Corporation by its auditors.');
    expect(proof.pdf).toContain('Initech Corporation is typed here as ordinary text.');
  });
});

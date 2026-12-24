import { createScanner, escapeAttr } from '@odt/xml';
import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import type { EnginePlanners, FormatPlanner, PartSession } from '../../src/core/contract';
import { applyToFile, scanFile } from '../../src/core/engine';
import { MOST_MATCHES } from '../../src/core/issues';
import { RuleError } from '../../src/core/matcher';
import { options, rule, skeleton, unzip, walk, zipOf } from './helpers';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ACME = [rule('Acme', 'Nova')];
const NOTHING: FormatPlanner = async () => ({ jobs: [], issues: [] });

/** A planner that walks the named parts with the toy walker. */
function walking(...parts: string[]): FormatPlanner {
  return async () => ({ jobs: parts.map((part) => ({ part, run: walk })), issues: [] });
}

function planners(word: FormatPlanner, common: FormatPlanner = NOTHING): EnginePlanners {
  return { word, powerpoint: NOTHING, excel: NOTHING, common };
}

const PARTS = {
  ...skeleton(),
  'word/document.xml': '<doc><p><t>Acme one</t></p><p><t>Acme two</t></p></doc>',
  'word/header1.xml': '<doc><p><r><t>Ac</t></r><r><t>me header</t></r></p></doc>',
  'word/media/image1.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xd0, 0xcf]),
  'docProps/core.xml': '<doc><p label="Title"><t>About Acme</t></p></doc>',
};
const PLAN = planners(walking('word/document.xml', 'word/header1.xml'), walking('docProps/core.xml'));

describe('scanFile', () => {
  it('reports the matches of every planned part, the format parts before the common ones', async () => {
    const report = await scanFile(PLAN, await zipOf(PARTS), 'letter.docx', ACME, options());
    expect(report.kind).toBe('word');
    expect(report.issues).toEqual([]);
    expect(report.matches.map((match) => [match.id, match.part, match.where.label, match.after])).toEqual([
      [0, 'word/document.xml', 'Paragraph 1', ' one'],
      [1, 'word/document.xml', 'Paragraph 2', ' two'],
      [2, 'word/header1.xml', 'Paragraph 1', ' header'],
      [3, 'docProps/core.xml', 'Title', ''],
    ]);
    expect(report).not.toHaveProperty('output');
  });

  it('runs the planner of the kind the file is, and passes on the issues planners raise', async () => {
    const called: string[] = [];
    const noting =
      (name: string): FormatPlanner =>
      async (_pkg, planOptions) => {
        called.push(`${name}:${planOptions.linkTargets}`);
        return { jobs: [], issues: [{ code: 'left-unchanged', severity: 'info', message: `${name} says hello.` }] };
      };
    const all = { word: noting('word'), powerpoint: noting('powerpoint'), excel: noting('excel'), common: noting('common') };
    const sheet = skeleton('xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
    const report = await scanFile(all, await zipOf(sheet), 'book.xlsx', ACME, options({ linkTargets: false }));
    expect(report.kind).toBe('excel');
    expect(called).toEqual(['excel:false', 'common:false']);
    expect(report.issues.map((issue) => issue.message)).toEqual(['excel says hello.', 'common says hello.']);
  });

  it('rejects with RuleError for a pattern that does not compile', async () => {
    const scanning = scanFile(PLAN, await zipOf(PARTS), 'letter.docx', [rule('(', '', { regex: true })], options());
    await expect(scanning).rejects.toBeInstanceOf(RuleError);
  });
});

describe('applyToFile', () => {
  it('writes the changed parts and carries every other entry over as it was', async () => {
    const file = await zipOf(PARTS, DOCX);
    const result = await applyToFile(PLAN, file, 'letter.docx', ACME, options());
    expect(result.applied).toBe(4);
    expect(result.issues).toEqual([]);
    expect(result.output?.type).toBe(DOCX);
    if (result.output === null) throw new Error('no output');
    const before = await unzip(file);
    const after = await unzip(result.output);
    expect(after.map(([name]) => name)).toEqual(before.map(([name]) => name));
    expect(Object.fromEntries(after)).toEqual({
      ...Object.fromEntries(before),
      'word/document.xml': '<doc><p><t>Nova one</t></p><p><t>Nova two</t></p></doc>',
      'word/header1.xml': '<doc><p><r><t>Nova</t></r><r><t xml:space="preserve"> header</t></r></p></doc>',
      'docProps/core.xml': '<doc><p label="Title"><t>About Nova</t></p></doc>',
    });
    const image = await (await openZip(result.output)).read('word/media/image1.png');
    expect(image).toEqual(PARTS['word/media/image1.png']);
  });

  it('gives the same matches, with the same ids, as a scan', async () => {
    const file = await zipOf(PARTS);
    const scanned = await scanFile(PLAN, file, 'letter.docx', ACME, options());
    const applied = await applyToFile(PLAN, file, 'letter.docx', ACME, options(), new Set([1, 2]));
    expect(applied.matches).toEqual(scanned.matches);
    expect(applied.kind).toBe(scanned.kind);
  });

  it('does not write the matches whose ids are excluded', async () => {
    const result = await applyToFile(PLAN, await zipOf(PARTS), 'letter.docx', ACME, options(), new Set([1, 2]));
    expect(result.applied).toBe(2);
    if (result.output === null) throw new Error('no output');
    expect(Object.fromEntries(await unzip(result.output))).toMatchObject({
      'word/document.xml': '<doc><p><t>Nova one</t></p><p><t>Acme two</t></p></doc>',
      'word/header1.xml': PARTS['word/header1.xml'],
      'docProps/core.xml': '<doc><p label="Title"><t>About Nova</t></p></doc>',
    });
  });

  it('returns no output when nothing matched, or everything was excluded', async () => {
    const file = await zipOf(PARTS);
    const unmatched = await applyToFile(PLAN, file, 'letter.docx', [rule('Zebra', 'Nova')], options());
    expect(unmatched).toMatchObject({ output: null, applied: 0, matches: [] });
    const excluded = await applyToFile(PLAN, file, 'letter.docx', ACME, options(), new Set([0, 1, 2, 3]));
    expect(excluded).toMatchObject({ output: null, applied: 0 });
    expect(excluded.matches).toHaveLength(4);
  });

  it('contains a job that throws: its part is reported, dropped and left untouched', async () => {
    const failing: FormatPlanner = async () => ({
      jobs: [
        { part: 'word/document.xml', run: walk },
        {
          part: 'word/header1.xml',
          run(session: PartSession) {
            walk(session);
            throw new Error('unexpected markup');
          },
        },
      ],
      issues: [],
    });
    const plan = planners(failing, walking('docProps/core.xml'));
    const file = await zipOf(PARTS);
    const scanned = await scanFile(plan, file, 'letter.docx', ACME, options());
    const result = await applyToFile(plan, file, 'letter.docx', ACME, options());
    expect(result.matches).toEqual(scanned.matches);
    expect(result.matches.map((match) => [match.id, match.part])).toEqual([
      [0, 'word/document.xml'],
      [1, 'word/document.xml'],
      [2, 'docProps/core.xml'],
    ]);
    expect(result.issues).toEqual([
      { code: 'part-unreadable', severity: 'warning', part: 'word/header1.xml', message: expect.stringContaining('word/header1.xml') },
    ]);
    expect(result.applied).toBe(3);
    if (result.output === null) throw new Error('no output');
    expect(Object.fromEntries(await unzip(result.output))).toMatchObject({
      'word/document.xml': '<doc><p><t>Nova one</t></p><p><t>Nova two</t></p></doc>',
      'word/header1.xml': PARTS['word/header1.xml'],
      'docProps/core.xml': '<doc><p label="Title"><t>About Nova</t></p></doc>',
    });
  });

  it('keeps the ids of the other parts when a part can be scanned but not written', async () => {
    const twice = (session: PartSession): void => {
      // Every paragraph is handed over twice, so writing would change the same text twice.
      walk(session);
      walk(session);
    };
    const plan = planners(async () => ({ jobs: [{ part: 'word/document.xml', run: twice }], issues: [] }), walking('docProps/core.xml'));
    const file = await zipOf(PARTS);
    const scanned = await scanFile(plan, file, 'letter.docx', ACME, options());
    expect(scanned.matches.map((match) => [match.id, match.part])).toEqual([
      [0, 'word/document.xml'],
      [1, 'word/document.xml'],
      [2, 'word/document.xml'],
      [3, 'word/document.xml'],
      [4, 'docProps/core.xml'],
    ]);
    const result = await applyToFile(plan, file, 'letter.docx', ACME, options());
    expect(result.matches).toEqual(scanned.matches.slice(4));
    expect(result.issues.map((issue) => [issue.code, issue.part])).toEqual([['part-unreadable', 'word/document.xml']]);
    expect(result.applied).toBe(1);
    if (result.output === null) throw new Error('no output');
    expect(Object.fromEntries(await unzip(result.output))).toMatchObject({
      'word/document.xml': PARTS['word/document.xml'],
      'docProps/core.xml': '<doc><p label="Title"><t>About Nova</t></p></doc>',
    });
  });

  it('contains a part that is not well-formed, or is not there at all', async () => {
    const parts = { ...PARTS, 'word/header1.xml': '<doc><p><t>Acme</t></p><' };
    const plan = planners(walking('word/header1.xml', 'word/footer9.xml', 'word/document.xml'));
    const result = await applyToFile(plan, await zipOf(parts), 'letter.docx', ACME, options());
    expect(result.issues.map((issue) => [issue.code, issue.part])).toEqual([
      ['part-unreadable', 'word/header1.xml'],
      ['part-unreadable', 'word/footer9.xml'],
    ]);
    expect(result.matches.map((match) => match.part)).toEqual(['word/document.xml', 'word/document.xml']);
    if (result.output === null) throw new Error('no output');
    expect(Object.fromEntries(await unzip(result.output))['word/header1.xml']).toBe('<doc><p><t>Acme</t></p><');
  });

  it('contains a part whose stored bytes fail their checksum', async () => {
    const stored = new TextEncoder().encode('<doc><p><t>Acme header</t></p></doc>');
    const bytes = new Uint8Array(await (await zipOf({ ...PARTS, 'word/header1.xml': stored })).arrayBuffer());
    const at = bytes.findIndex((_byte, index) => stored.every((byte, offset) => bytes[index + offset] === byte));
    bytes[at + 12] ^= 0x20;
    const result = await applyToFile(PLAN, new Blob([bytes]), 'letter.docx', ACME, options());
    expect(result.issues.map((issue) => [issue.code, issue.part])).toEqual([['part-unreadable', 'word/header1.xml']]);
    expect(result.matches.map((match) => match.part)).toEqual(['word/document.xml', 'word/document.xml', 'docProps/core.xml']);
    expect(result.applied).toBe(3);
    if (result.output === null) throw new Error('no output');
    const written = await openZip(result.output);
    expect(new TextDecoder().decode(await written.read('docProps/core.xml'))).toBe('<doc><p label="Title"><t>About Nova</t></p></doc>');
    await expect(written.read('word/header1.xml')).rejects.toMatchObject({ code: 'bad-crc' });
  });

  it('reports a file whose planner fails as damaged', async () => {
    const broken: FormatPlanner = async () => {
      throw new Error('no main part');
    };
    const result = await applyToFile(planners(broken, walking('docProps/core.xml')), await zipOf(PARTS), 'letter.docx', ACME, options());
    expect(result).toMatchObject({ kind: 'word', matches: [], output: null, applied: 0 });
    expect(result.issues.map((issue) => [issue.code, issue.severity])).toEqual([['damaged', 'error']]);
  });

  it('reports a file as damaged when an entry no job touches cannot be carried over', async () => {
    const bytes = new Uint8Array(await (await zipOf(PARTS)).arrayBuffer());
    // The local header of the picture comes 30 bytes before the first copy of its name; without
    // its signature the picture cannot be found again, though every XML part still reads well.
    const name = new TextEncoder().encode('word/media/image1.png');
    const at = bytes.findIndex((_byte, index) => name.every((byte, offset) => bytes[index + offset] === byte));
    bytes.fill(0, at - 30, at - 26);
    const file = new Blob([bytes]);
    expect((await scanFile(PLAN, file, 'letter.docx', ACME, options())).matches).toHaveLength(4);
    const result = await applyToFile(PLAN, file, 'letter.docx', ACME, options());
    expect(result).toMatchObject({ kind: 'word', output: null, applied: 0 });
    expect(result.matches).toHaveLength(4);
    expect(result.issues.map((issue) => issue.code)).toEqual(['damaged']);
  });

  it('writes a part back in the encoding it was stored in', async () => {
    const utf16 = (text: string): Uint8Array => {
      const bytes = new Uint8Array(2 + text.length * 2);
      bytes.set([0xff, 0xfe]);
      for (let i = 0; i < text.length; i++) {
        bytes[2 + i * 2] = text.charCodeAt(i) & 0xff;
        bytes[3 + i * 2] = text.charCodeAt(i) >> 8;
      }
      return bytes;
    };
    const parts = { ...skeleton(), 'word/document.xml': utf16('<doc><p><t>Acme São Paulo</t></p></doc>') };
    const result = await applyToFile(planners(walking('word/document.xml')), await zipOf(parts), 'a.docx', ACME, options());
    if (result.output === null) throw new Error('no output');
    const written = await (await openZip(result.output)).read('word/document.xml');
    expect(written).toEqual(utf16('<doc><p><t>Nova São Paulo</t></p></doc>'));
  });

  it('replaces a cached copy in a later part in step with the text it copies', async () => {
    const parts = {
      ...skeleton(),
      'word/document.xml': '<doc><p group="data"><t>Acme sales</t></p><p group="data"><t>Acme costs</t></p></doc>',
      'word/charts/chart1.xml': '<doc><p echoes="data"><t>Acme costs</t></p><p echoes="data"><t>Acme sales</t></p><p><t>Acme chart</t></p></doc>',
    };
    const plan = planners(walking('word/document.xml'), walking('word/charts/chart1.xml'));
    const file = await zipOf(parts);
    const scanned = await scanFile(plan, file, 'report.docx', ACME, options());
    expect(scanned.matches.map((match) => [match.id, match.part, match.after])).toEqual([
      [0, 'word/document.xml', ' sales'],
      [1, 'word/document.xml', ' costs'],
      [2, 'word/charts/chart1.xml', ' chart'],
    ]);
    const result = await applyToFile(plan, file, 'report.docx', ACME, options(), new Set([1]));
    expect(result.applied).toBe(2);
    if (result.output === null) throw new Error('no output');
    expect(Object.fromEntries(await unzip(result.output))).toMatchObject({
      'word/document.xml': '<doc><p group="data"><t>Nova sales</t></p><p group="data"><t>Acme costs</t></p></doc>',
      'word/charts/chart1.xml': '<doc><p echoes="data"><t>Acme costs</t></p><p echoes="data"><t>Nova sales</t></p><p><t>Nova chart</t></p></doc>',
    });
  });

  it('writes a part whose only changes are copies of another part', async () => {
    const parts = {
      ...skeleton(),
      'word/document.xml': '<doc><p group="data"><t>Acme</t></p></doc>',
      'word/charts/chart1.xml': '<doc><p echoes="data"><t>Acme</t></p></doc>',
    };
    const plan = planners(walking('word/document.xml', 'word/charts/chart1.xml'));
    const result = await applyToFile(plan, await zipOf(parts), 'report.docx', ACME, options());
    expect(result.applied).toBe(1);
    if (result.output === null) throw new Error('no output');
    expect(Object.fromEntries(await unzip(result.output))['word/charts/chart1.xml']).toBe(
      '<doc><p echoes="data"><t>Nova</t></p></doc>',
    );
  });

  it('gives a part that two jobs share to the second as the first left it', async () => {
    const links = (session: PartSession): void => {
      const scanner = createScanner(session.src);
      while (scanner.next()) {
        if (scanner.name !== 'link' || scanner.kind !== 'empty') continue;
        for (const attr of scanner.attrs()) {
          const scope = session.scope({ kind: 'link', label: 'Link' });
          scope.text({ start: attr.start, end: attr.end, text: attr.value, encode: escapeAttr });
          scope.close();
        }
      }
    };
    const parts = { ...skeleton(), 'word/document.xml': '<doc><p><t>Acme site</t></p><link to="https://acme.example/"/></doc>' };
    const plan = planners(walking('word/document.xml'), async () => ({ jobs: [{ part: 'word/document.xml', run: links }], issues: [] }));
    const file = await zipOf(parts);
    const rules = [rule('acme', 'nova-group')];
    const scanned = await scanFile(plan, file, 'a.docx', rules, options());
    const result = await applyToFile(plan, file, 'a.docx', rules, options());
    expect(result.matches).toEqual(scanned.matches);
    expect(result.matches.map((match) => [match.id, match.where.kind])).toEqual([
      [0, 'body'],
      [1, 'link'],
    ]);
    if (result.output === null) throw new Error('no output');
    expect(Object.fromEntries(await unzip(result.output))['word/document.xml']).toBe(
      '<doc><p><t>nova-group site</t></p><link to="https://nova-group.example/"/></doc>',
    );
  });

  it('finds a planned part whatever the case of its name', async () => {
    const plan = planners(walking('Word/Document.XML'));
    const result = await applyToFile(plan, await zipOf(PARTS), 'letter.docx', ACME, options());
    expect(result.matches.map((match) => match.part)).toEqual(['word/document.xml', 'word/document.xml']);
    if (result.output === null) throw new Error('no output');
    expect((await unzip(result.output)).map(([name]) => name)).toEqual(Object.keys(PARTS));
  });
});

describe('a rule that runs away', () => {
  it('leaves a file with more matches than can be listed alone, and says so', async () => {
    const paragraphs = '<p><t>Acme</t></p>'.repeat(MOST_MATCHES + 1);
    const flooded = await zipOf({ ...PARTS, 'word/document.xml': `<doc>${paragraphs}</doc>` }, DOCX);

    const report = await scanFile(PLAN, flooded, 'flooded.docx', ACME, options());
    expect(report.matches).toEqual([]);
    expect(report.issues.map((issue) => issue.code)).toEqual(['too-many-matches']);

    const applied = await applyToFile(PLAN, flooded, 'flooded.docx', ACME, options());
    expect(applied).toMatchObject({ output: null, applied: 0, matches: [] });
  });

  it('still handles a file with exactly as many matches as the limit', async () => {
    // The header and the title each hold one more match.
    const paragraphs = '<p><t>Acme</t></p>'.repeat(MOST_MATCHES - 2);
    const busy = await zipOf({ ...PARTS, 'word/document.xml': `<doc>${paragraphs}</doc>` }, DOCX);
    const report = await scanFile(PLAN, busy, 'busy.docx', ACME, options());
    expect(report.issues).toEqual([]);
    expect(report.matches).toHaveLength(MOST_MATCHES);
  });
});

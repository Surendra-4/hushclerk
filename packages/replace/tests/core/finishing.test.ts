import { describe, expect, it } from 'vitest';
import type { EnginePlanners, FormatPlanner, PartRewrite } from '../../src/core/contract';
import { applyToFile, scanFile } from '../../src/core/engine';
import { options, rule, skeleton, unzip, walk, zipOf } from './helpers';

const ACME = [rule('Acme', 'Nova')];
const NOTHING: FormatPlanner = async () => ({ jobs: [], issues: [] });
const PARTS = {
  ...skeleton(),
  'word/document.xml': '<doc><p><t>Acme one</t></p></doc>',
  'word/settings.xml': '<settings/>',
};

/** Planners that walk the document and, to finish, hand back `rewrites`; `calls` counts how often they were asked. */
function finishing(rewrites: PartRewrite[]): { planners: EnginePlanners; calls: () => number } {
  let calls = 0;
  const word: FormatPlanner = async () => ({
    jobs: [{ part: 'word/document.xml', run: walk }],
    issues: [],
    finish: () => {
      calls += 1;
      return rewrites;
    },
  });
  return { planners: { word, powerpoint: NOTHING, excel: NOTHING, common: NOTHING }, calls: () => calls };
}

async function written(file: Blob | null): Promise<Record<string, string>> {
  if (file === null) throw new Error('Nothing was written.');
  return Object.fromEntries(await unzip(file));
}

describe('the finishing step of a plan', () => {
  it('runs once after the jobs, on each part as it then stands, and its parts count as changed', async () => {
    const { planners, calls } = finishing([
      { part: 'word/settings.xml', rewrite: (src) => src.replace('<settings/>', '<settings recalculate="1"/>') },
      { part: 'word/document.xml', rewrite: (src) => `${src}<!--saw ${src.includes('Nova one') ? 'the new' : 'the old'} text-->` },
    ]);
    const result = await applyToFile(planners, await zipOf(PARTS), 'letter.docx', ACME, options());
    expect(calls()).toBe(1);
    expect(result.issues).toEqual([]);
    const parts = await written(result.output);
    expect(parts['word/settings.xml']).toBe('<settings recalculate="1"/>');
    expect(parts['word/document.xml']).toBe('<doc><p><t>Nova one</t></p></doc><!--saw the new text-->');
  });

  it('is left out by a scan, and by an apply that writes no match', async () => {
    const { planners, calls } = finishing([{ part: 'word/settings.xml', rewrite: () => '<settings changed="1"/>' }]);
    const file = await zipOf(PARTS);
    await scanFile(planners, file, 'letter.docx', ACME, options());
    const result = await applyToFile(planners, file, 'letter.docx', ACME, options(), new Set([0]));
    expect(calls()).toBe(0);
    expect(result.output).toBeNull();
  });

  it('changes nothing where a rewrite hands the source back', async () => {
    const { planners } = finishing([{ part: 'word/settings.xml', rewrite: (src) => src }]);
    const result = await applyToFile(planners, await zipOf(PARTS), 'letter.docx', ACME, options());
    expect((await written(result.output))['word/settings.xml']).toBe('<settings/>');
  });

  it('reports a rewrite that fails and still writes the matches', async () => {
    const { planners } = finishing([
      {
        part: 'word/settings.xml',
        rewrite: () => {
          throw new Error('The settings cannot be read.');
        },
      },
    ]);
    const result = await applyToFile(planners, await zipOf(PARTS), 'letter.docx', ACME, options());
    expect(result.issues.map((issue) => `${issue.code} ${issue.part}`)).toEqual(['part-unreadable word/settings.xml']);
    expect((await written(result.output))['word/document.xml']).toBe('<doc><p><t>Nova one</t></p></doc>');
  });
});

describe('a part that carries a DOCTYPE', () => {
  const DECLARED = {
    ...PARTS,
    'word/document.xml': '<!DOCTYPE doc [<!ENTITY who "Acme">]>\n<doc><p><t>&who; and Acme</t></p></doc>',
    'word/header1.xml': '<doc><p><t>Acme header</t></p></doc>',
  };
  const planners: EnginePlanners = {
    word: async () => ({
      jobs: ['word/document.xml', 'word/header1.xml'].map((part) => ({ part, run: walk })),
      issues: [],
    }),
    powerpoint: NOTHING,
    excel: NOTHING,
    common: NOTHING,
  };

  it('is left as it is and reported, while the other parts are processed', async () => {
    const result = await applyToFile(planners, await zipOf(DECLARED), 'letter.docx', ACME, options());
    expect(result.matches.map((match) => match.part)).toEqual(['word/header1.xml']);
    expect(result.issues).toEqual([
      {
        code: 'part-unreadable',
        severity: 'warning',
        message:
          'One part of this file (word/document.xml) is not in the form Word writes it in (it starts with a DOCTYPE), so it was left unchanged.',
        part: 'word/document.xml',
      },
    ]);
    const parts = await written(result.output);
    expect(parts['word/document.xml']).toBe(DECLARED['word/document.xml']);
    expect(parts['word/header1.xml']).toBe('<doc><p><t>Nova header</t></p></doc>');
  });
});

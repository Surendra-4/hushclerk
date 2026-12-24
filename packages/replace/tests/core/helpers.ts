import { createScanner, escapeAttr } from '@odt/xml';
import { createZip, openZip } from '@odt/zip';
import type { PartSession, ScopeBuilder } from '../../src/core/contract';
import { BOUNDARY, compileRules } from '../../src/core/matcher';
import { createFileSession, type PartResult } from '../../src/core/session';
import type { EngineOptions, MatchLocation, Rule } from '../../src/types';

export function rule(find: string, replace: string, flags: Partial<Rule> = {}): Rule {
  return { find, replace, matchCase: false, wholeWord: false, regex: false, ...flags };
}

export function options(overrides: Partial<EngineOptions> = {}): EngineOptions {
  return {
    keepAllCaps: false,
    looseTypography: false,
    notesAndComments: true,
    documentProperties: true,
    linkTargets: true,
    ...overrides,
  };
}

/** A seeded generator of numbers in [0, 1) (mulberry32), so that a failing random case can be replayed. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The characters the toy markup's one-character elements stand for. */
const CHARS: ReadonlyMap<string, string> = new Map([
  ['tab', '\t'],
  ['br', '\n'],
  ['nbh', '\u2011'],
  ['soft', ''],
]);

/**
 * A walker for the toy markup these tests are written in, small enough to read at a glance:
 *
 *   <p> or <w:p>            a scope; label, group, echoes and n (occurrences) attributes are passed on
 *   <t> or <w:t>            a text slot in the innermost scope, with its start tag as spaceTag
 *   <tab/> <br/> <nbh/>     one-character elements; <soft/> is the one that shows nothing
 *   <pic/>                  a boundary
 *   <a href="…"/>           a scope of its own holding the attribute value, written back with escapeAttr
 *   <alt> <fallback>        markup-compatibility alternates; everything before <fallback> is preferred
 *   <keep reason="…">       text reported through leftUnchanged
 *
 * Any other element is formatting and ignored.
 */
export function walk(session: PartSession): void {
  const scanner = createScanner(session.src);
  const scopes: ScopeBuilder[] = [];
  let paragraphs = 0;
  let textTag: { start: number; end: number } | undefined;
  let keep: { where: MatchLocation; reason: string } | undefined;
  while (scanner.next()) {
    const name = scanner.name.replace(/^w:/, '');
    const scope = scopes.at(-1);
    if (scanner.kind === 'text') {
      if (textTag !== undefined && scope !== undefined) {
        scope.text({ start: scanner.start, end: scanner.end, text: scanner.text(), spaceTag: textTag });
      } else if (keep !== undefined) {
        session.leftUnchanged(keep.where, scanner.text(), keep.reason);
      }
    } else if (scanner.kind === 'close') {
      if (name === 'p') scopes.pop()?.close();
      else if (name === 't') textTag = undefined;
      else if (name === 'keep') keep = undefined;
      else if (name === 'alt') session.endAlternates();
    } else if (scanner.kind === 'open' || scanner.kind === 'empty') {
      if (name === 'p') {
        paragraphs += 1;
        const occurrences = scanner.attr('n');
        const builder = session.scope(
          { kind: 'body', label: scanner.attr('label') ?? `Paragraph ${paragraphs}` },
          {
            group: scanner.attr('group'),
            echoes: scanner.attr('echoes'),
            occurrences: occurrences === undefined ? undefined : Number(occurrences),
          },
        );
        if (scanner.kind === 'empty') builder.close();
        else scopes.push(builder);
      } else if (name === 't' && scanner.kind === 'open') {
        textTag = { start: scanner.start, end: scanner.end };
      } else if (name === 'a') {
        const link = session.scope({ kind: 'link', label: 'Link' });
        for (const attr of scanner.attrs()) {
          if (attr.name === 'href') link.text({ start: attr.start, end: attr.end, text: attr.value, encode: escapeAttr });
        }
        link.close();
      } else if (name === 'keep') {
        keep = { where: { kind: 'cell', label: scanner.attr('label') ?? 'Sheet1!A1' }, reason: scanner.attr('reason') ?? '' };
      } else if (name === 'pic') {
        scope?.boundary();
      } else if (name === 'alt') {
        session.beginAlternates();
      } else if (name === 'fallback') {
        session.fallbackBranch();
      } else {
        const char = CHARS.get(name);
        if (char !== undefined) scope?.char(scanner.start, scanner.end, char);
      }
    }
  }
}

/** The text of every scope of a toy document, in the order the scopes close. */
export function scopeTexts(src: string): string[] {
  const texts: string[] = [];
  const reader: PartSession = {
    part: '',
    src,
    options: options(),
    scope() {
      let text = '';
      return {
        text: (slot) => void (text += slot.text),
        char: (_start, _end, char) => void (text += char),
        boundary: () => void (text += BOUNDARY),
        close: () => void texts.push(text),
      };
    },
    beginAlternates() {},
    fallbackBranch() {},
    endAlternates() {},
    leftUnchanged() {},
  };
  walk(reader);
  return texts;
}

export const WORD_MAIN_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
export const OFFICE_DOCUMENT_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** The two parts every package starts with; they name `main` as the main part, of type `mainType`. */
export function skeleton(
  main = 'word/document.xml',
  mainType = WORD_MAIN_TYPE,
  relationshipType = OFFICE_DOCUMENT_TYPE,
): Record<string, string> {
  return {
    '[Content_Types].xml':
      `${DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/${main}" ContentType="${mainType}"/></Types>`,
    '_rels/.rels':
      `${DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${relationshipType}" Target="${main}"/></Relationships>`,
  };
}

/** Zips parts into a file of the given MIME type. Text parts are deflated, as Office writes them. */
export async function zipOf(parts: Record<string, string | Uint8Array>, type = ''): Promise<Blob> {
  const inputs = Object.entries(parts).map(([name, data]) => ({
    name,
    data: typeof data === 'string' ? new TextEncoder().encode(data) : data,
    compress: typeof data === 'string',
  }));
  return new Blob([await createZip(inputs)], { type });
}

/** The entries of a zip in order, each decoded as UTF-8. */
export async function unzip(file: Blob): Promise<[name: string, text: string][]> {
  const archive = await openZip(file);
  const entries: [string, string][] = [];
  for (const entry of archive.entries) {
    entries.push([entry.name, new TextDecoder().decode(await archive.read(entry))]);
  }
  return entries;
}

/** Runs the toy walker over one part and writes every match whose id is not in `excluded`. */
export function apply(
  src: string,
  rules: Rule[],
  overrides: Partial<EngineOptions> = {},
  excluded: readonly number[] = [],
): PartResult {
  const engineOptions = options(overrides);
  const file = createFileSession(compileRules(rules, engineOptions), engineOptions, (id) => !excluded.includes(id));
  const part = file.open('part.xml', src);
  walk(part);
  return part.finish();
}

/** Runs the toy walker over one part without writing anything. */
export function scan(src: string, rules: Rule[], overrides: Partial<EngineOptions> = {}): PartResult {
  const engineOptions = options(overrides);
  const file = createFileSession(compileRules(rules, engineOptions), engineOptions, () => false);
  const part = file.open('part.xml', src);
  walk(part);
  return part.finish();
}

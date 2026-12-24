import { escapeText } from '@odt/xml';
import { describe, expect, it } from 'vitest';
import { BOUNDARY, compileRules, findMatches, type TextMatch } from '../../src/core/matcher';
import { createFileSession } from '../../src/core/session';
import type { Rule } from '../../src/types';
import { options, rule, scopeTexts, seeded, walk } from './helpers';

/** One thing in a generated paragraph: a slot, a one-character element, or a boundary. */
interface Item {
  kind: 'slot' | 'char' | 'boundary';
  /** What it adds to the paragraph's text. */
  text: string;
  /** Its markup in the generated source. */
  source: string;
  /** For a slot: the markup around its character data. */
  open: string;
  close: string;
}

interface Paragraph {
  items: Item[];
  text: string;
}

type Random = () => number;

/** A round takes about a millisecond, but the machine that runs the tests is shared and often busy. */
const TIMEOUT = 180_000;
const LETTERS = ['a', 'a', 'a', 'b', 'b', 'A', 'B', ' ', ' ', '-', "'", '\u2019', '\u00A0', '&', '<', '>', '"', '1', 'é', '😀'];
const ELEMENTS: [markup: string, char: string][] = [
  ['<tab/>', '\t'],
  ['<br/>', '\n'],
  ['<nbh/>', '\u2011'],
  ['<soft/>', ''],
  ['<soft/>', ''],
];
const TAGS: [open: string, close: string][] = [
  ['<t>', '</t>'],
  ['<t>', '</t>'],
  ['<t xml:space="preserve">', '</t>'],
  ['<w:t>', '</w:t>'],
  ['<t id="7">', '</t>'],
];
const PATTERNS = ['a+', '[ab]{2,3}', '\\s+', 'b*', '(a)(b)?', '.', 'a|ab|abc', '\\p{L}+', '[^a]+', 'a(?=b)', '(?<=a)b', '\\t', '\\n|-', '(?<x>b)a'];
const TEMPLATES = ['', 'X', '$&$&', '[$1|$2]', ' pad ', '$$', 'é<&>', '$<x>!', ' $&'];
const TEXTS = ['', 'x', 'Nova', ' y', 'z ', ' ', 'a', 'ab', '<&>"', 'A\tB', "q'r", '\n'];
const PICTURE: Item = { kind: 'boundary', text: BOUNDARY, source: '<pic/>', open: '', close: '' };

function below(random: Random, limit: number): number {
  return Math.floor(random() * limit);
}

function pick<T>(random: Random, from: readonly T[]): T {
  return from[below(random, from.length)];
}

function element([source, text]: [string, string]): Item {
  return { kind: 'char', text, source, open: '', close: '' };
}

/** A slot holding `text`, its character data written the awkward ways a producer may write it. */
function slot(text: string, random: Random): Item {
  const [tag, end] = pick(random, TAGS);
  const open = `<r>${random() < 0.5 ? '<b/>' : ''}${tag}`;
  const close = `${end}</r>`;
  let data = '';
  for (const char of text) {
    if (char === '&') data += '&amp;';
    else if (char === '<') data += '&lt;';
    else if (char === '>' && random() < 0.5) data += '&gt;';
    else if (char === '"' && random() < 0.5) data += '&quot;';
    else if (char === "'" && random() < 0.5) data += '&apos;';
    else if (random() < 0.15) data += `&#x${(char.codePointAt(0) ?? 0).toString(16)};`;
    else data += char;
  }
  return { kind: 'slot', text, source: open + data + close, open, close };
}

function paragraphOf(items: Item[]): Paragraph {
  return { items, text: items.map((item) => item.text).join('') };
}

function randomParagraph(random: Random): Paragraph {
  return paragraphOf(
    Array.from({ length: 1 + below(random, 7) }, () => {
      const roll = random();
      if (roll < 0.1) return PICTURE;
      if (roll < 0.3) return element(pick(random, ELEMENTS));
      return slot(Array.from({ length: below(random, 6) }, () => pick(random, LETTERS)).join(''), random);
    }),
  );
}

/** The same text stored another way: other slots, and tabs and breaks as elements or as characters. */
function recut(text: string, random: Random): Paragraph {
  const items: Item[] = [];
  let pending = '';
  const flush = (): void => {
    if (pending !== '') items.push(slot(pending, random));
    pending = '';
  };
  for (const char of text) {
    const stand = ELEMENTS.find(([, shown]) => shown === char);
    if (char === BOUNDARY || (stand !== undefined && random() < 0.5)) {
      flush();
      items.push(stand === undefined ? PICTURE : element(stand));
      continue;
    }
    pending += char;
    if (random() < 0.3) flush();
    if (random() < 0.1) {
      flush();
      items.push(element(['<soft/>', '']));
    }
  }
  flush();
  return paragraphOf(items);
}

function randomRules(paragraphs: readonly Paragraph[], random: Random): Rule[] {
  return Array.from({ length: 1 + below(random, 4) }, () => {
    const flags = { matchCase: random() < 0.5, wholeWord: random() < 0.2 };
    if (random() < 0.4) return rule(pick(random, PATTERNS), pick(random, TEMPLATES), { ...flags, regex: true });
    const { text } = pick(random, paragraphs);
    const from = below(random, text.length + 1);
    const typed = pick(random, LETTERS) + pick(random, LETTERS);
    return rule(random() < 0.8 ? text.slice(from, from + 1 + below(random, 4)) : typed, pick(random, TEXTS), flags);
  });
}

function markup(paragraph: Paragraph, attributes = ''): string {
  return `<p${attributes}>${paragraph.items.map((item) => item.source).join('')}</p>`;
}

/** For each position of a paragraph's text, the index of the item it comes from. */
function owners(paragraph: Paragraph): number[] {
  const owner: number[] = [];
  paragraph.items.forEach((item, index) => {
    for (let unit = 0; unit < item.text.length; unit++) owner.push(index);
  });
  return owner;
}

/** The positions of a match that lie in slots: where a replacement can go, and what makes a match mixed. */
function slotPositions(paragraph: Paragraph, match: TextMatch): number[] {
  const owner = owners(paragraph);
  const positions: number[] = [];
  for (let position = match.start; position < match.end; position++) {
    if (paragraph.items[owner[position]].kind === 'slot') positions.push(position);
  }
  return positions;
}

/** A match the contract reports: it changes the text, and has a slot character to be written at. */
function reportable(paragraph: Paragraph, match: TextMatch): boolean {
  return (
    paragraph.text.slice(match.start, match.end) !== match.replacement && slotPositions(paragraph, match).length > 0
  );
}

function spliced(text: string, matches: readonly TextMatch[]): string {
  let out = '';
  let last = 0;
  for (const match of matches) {
    out += text.slice(last, match.start) + match.replacement;
    last = match.end;
  }
  return out + text.slice(last);
}

/**
 * What the contract says must come out, worked out one character at a time: a replacement goes
 * in front of the first slot character its match covers, every other covered slot character and
 * covered element goes, and a slot no match touches keeps its bytes.
 */
function expectedSource(paragraph: Paragraph, written: readonly TextMatch[]): string {
  const within = (position: number): TextMatch | undefined =>
    written.find((match) => match.start <= position && position < match.end);
  let source = '';
  let offset = 0;
  for (const item of paragraph.items) {
    if (item.kind === 'char') {
      const gone =
        item.text === ''
          ? written.some((match) => match.start < offset && offset < match.end)
          : within(offset) !== undefined;
      source += gone ? '' : item.source;
    } else if (item.kind === 'slot') {
      let rewritten = '';
      let touched = false;
      for (let unit = 0; unit < item.text.length; unit++) {
        const match = within(offset + unit);
        if (match === undefined) rewritten += item.text[unit];
        else {
          touched = true;
          if (slotPositions(paragraph, match)[0] === offset + unit) rewritten += match.replacement;
        }
      }
      if (!touched) source += item.source;
      else {
        const preserve = /^[ \t\r\n]|[ \t\r\n]$/.test(rewritten) && !item.open.includes('xml:space');
        const open = preserve ? item.open.replace(/<(w:)?t/, '$& xml:space="preserve"') : item.open;
        source += open + escapeText(rewritten) + item.close;
      }
    } else {
      source += item.source;
    }
    offset += item.text.length;
  }
  return `<p>${source}</p>`;
}

describe('applying matches to text cut into random pieces', () => {
  it('writes exactly what the same matches do to the plain text, and changes nothing else', () => {
    const rounds = 2500;
    const random = seeded(7);
    let reportedInAll = 0;
    let appliedInAll = 0;
    for (let round = 0; round < rounds; round++) {
      const paragraphs = Array.from({ length: 1 + below(random, 3) }, () => randomParagraph(random));
      const rules = randomRules(paragraphs, random);
      const engineOptions = options({ keepAllCaps: random() < 0.5, looseTypography: random() < 0.5 });
      const excluded = new Set(Array.from({ length: 60 }, (_unused, id) => id).filter(() => random() < 0.3));
      const src = `<doc>${paragraphs.map((paragraph) => markup(paragraph)).join('')}</doc>`;
      const compiled = compileRules(rules, engineOptions);
      const context = `round ${round}: ${JSON.stringify({ src, rules, engineOptions, excluded: [...excluded] })}`;

      let nextId = 0;
      let applied = 0;
      let source = '';
      const texts: string[] = [];
      const reported: unknown[] = [];
      for (const paragraph of paragraphs) {
        const written: TextMatch[] = [];
        for (const match of findMatches(compiled, paragraph.text)) {
          if (!reportable(paragraph, match)) continue;
          const id = nextId++;
          const owner = owners(paragraph);
          const slots = new Set(slotPositions(paragraph, match).map((position) => owner[position]));
          reported.push([id, match.rule, paragraph.text.slice(match.start, match.end), match.replacement, slots.size > 1]);
          if (!excluded.has(id)) written.push(match);
        }
        applied += written.length;
        texts.push(spliced(paragraph.text, written));
        source += expectedSource(paragraph, written);
      }

      const applying = createFileSession(compiled, engineOptions, (id) => !excluded.has(id)).open('part.xml', src);
      walk(applying);
      const result = applying.finish();
      expect(result.src, context).toBe(`<doc>${source}</doc>`);
      expect(scopeTexts(result.src), context).toEqual(texts);
      expect(
        result.matches.map((match) => [match.id, match.rule, match.found, match.replacement, match.mixedFormatting]),
        context,
      ).toEqual(reported);
      expect(result.applied, context).toBe(applied);

      const scanning = createFileSession(compiled, engineOptions, () => false).open('part.xml', src);
      walk(scanning);
      const scanned = scanning.finish();
      expect(scanned.src, context).toBe(src);
      expect(scanned.matches, context).toEqual(result.matches);

      reportedInAll += reported.length;
      appliedInAll += applied;
    }
    // The generator must keep producing cases that exercise the code, or the test proves nothing.
    expect(reportedInAll).toBeGreaterThan(rounds);
    expect(appliedInAll).toBeGreaterThan(rounds / 2);
  }, TIMEOUT);

  it('keeps fallbacks and cached copies in step with the text they repeat', () => {
    const rounds = 1500;
    const random = seeded(11);
    let copiesInAll = 0;
    let writtenInCopies = 0;
    for (let round = 0; round < rounds; round++) {
      // Each block is some paragraphs, then perhaps their fallback, then perhaps a cached copy of one.
      const blocks = Array.from({ length: 1 + below(random, 3) }, () => {
        // Recut, so that a tab or a break is an element in one copy and a character of a slot in another.
        const preferred = Array.from({ length: 1 + below(random, 2) }, () => recut(randomParagraph(random).text, random));
        const roll = random();
        const fallback =
          roll < 0.5
            ? preferred.map((paragraph) => recut(paragraph.text, random))
            : roll < 0.65
              ? preferred.map((paragraph) => recut(`${paragraph.text}a`, random))
              : roll < 0.75
                ? preferred.slice(1).map((paragraph) => recut(paragraph.text, random))
                : null;
        const echo = random() < 0.5 ? recut(pick(random, preferred).text, random) : null;
        return { preferred, fallback, echo };
      });
      const paragraphs = blocks.flatMap(({ preferred, fallback, echo }) => [...preferred, ...(fallback ?? []), ...(echo ? [echo] : [])]);
      const rules = randomRules(paragraphs, random);
      const engineOptions = options({ keepAllCaps: random() < 0.5, looseTypography: random() < 0.5 });
      const excluded = new Set(Array.from({ length: 60 }, (_unused, id) => id).filter(() => random() < 0.4));
      const compiled = compileRules(rules, engineOptions);
      const src = `<doc>${blocks
        .map(({ preferred, fallback, echo }) => {
          const first = preferred.map((paragraph) => markup(paragraph, ' group="g"')).join('');
          const body = fallback === null ? first : `<alt><choice>${first}</choice><fallback>${fallback.map((paragraph) => markup(paragraph)).join('')}</fallback></alt>`;
          return body + (echo === null ? '' : markup(echo, ' echoes="g"'));
        })
        .join('')}</doc>`;
      const context = `round ${round}: ${JSON.stringify({ src, rules, engineOptions, excluded: [...excluded] })}`;

      // The model: which matches of each paragraph are written, in the order the scopes close.
      let nextId = 0;
      const texts: string[] = [];
      const reported: unknown[] = [];
      const decisions = new Map<Paragraph, boolean[]>();
      const cached = new Map<string, { paragraphs: Paragraph[]; taken: number }>();
      const settle = (paragraph: Paragraph, leader: Paragraph | undefined): void => {
        const matches = findMatches(compiled, paragraph.text);
        const written = matches.map((match, index) => {
          if (!reportable(paragraph, match)) return false;
          if (leader !== undefined) return decisions.get(leader)?.[index] === true;
          const id = nextId++;
          reported.push([id, paragraph.text.slice(match.start, match.end)]);
          return !excluded.has(id);
        });
        decisions.set(paragraph, written);
        texts.push(spliced(paragraph.text, matches.filter((_match, index) => written[index])));
        if (leader !== undefined) {
          copiesInAll += 1;
          writtenInCopies += written.filter(Boolean).length;
        }
      };
      for (const { preferred, fallback, echo } of blocks) {
        for (const paragraph of preferred) {
          settle(paragraph, undefined);
          const same = cached.get(paragraph.text);
          if (same === undefined) cached.set(paragraph.text, { paragraphs: [paragraph], taken: 0 });
          else same.paragraphs.push(paragraph);
        }
        const mirrors =
          fallback !== null &&
          fallback.length === preferred.length &&
          fallback.every((paragraph, index) => paragraph.text === preferred[index].text);
        (fallback ?? []).forEach((paragraph, index) => settle(paragraph, mirrors ? preferred[index] : undefined));
        if (echo !== null) {
          const same = cached.get(echo.text);
          const leader = same?.paragraphs[same.taken < same.paragraphs.length ? same.taken++ : 0];
          settle(echo, leader);
        }
      }

      const applying = createFileSession(compiled, engineOptions, (id) => !excluded.has(id)).open('part.xml', src);
      walk(applying);
      const result = applying.finish();
      expect(scopeTexts(result.src), context).toEqual(texts);
      expect(result.matches.map((match) => [match.id, match.found]), context).toEqual(reported);
    }
    expect(copiesInAll).toBeGreaterThan(rounds / 2);
    expect(writtenInCopies).toBeGreaterThan(rounds / 4);
  }, TIMEOUT);
});

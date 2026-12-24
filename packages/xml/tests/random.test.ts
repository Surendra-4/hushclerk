import { describe, expect, it } from 'vitest';
import { createNsScanner, createScanner, parseXml } from '../src/index';
import { expectedTree, randomDocument, type ExpectedToken } from './support/random-xml';

/** Everything the scanner says about one token, and the same laid out from the generator's record. */
interface Observation {
  kind: string;
  start: number;
  end: number;
  raw: string;
  name: string;
  ns: string;
  local: string;
  depth: number;
  text: string;
  attrs: { name: string; raw: string; value: string }[];
  /** attr(name) and attrNs(ns, local) for every attribute the generator wrote. */
  byName: (string | undefined)[];
  byNamespace: (string | undefined)[];
}

function expected(tokens: ExpectedToken[]): Observation[] {
  let offset = 0;
  return tokens.map((token) => {
    const start = offset;
    offset += token.raw.length;
    return {
      kind: token.kind,
      start,
      end: offset,
      raw: token.raw,
      name: token.name,
      ns: token.ns,
      local: token.local,
      depth: token.depth,
      text: token.text,
      attrs: token.attrs.map(({ name, raw, value }) => ({ name, raw, value })),
      byName: token.attrs.map((attr) => attr.value),
      byNamespace: token.attrs.map((attr) => attr.value),
    };
  });
}

function observed(src: string, tokens: ExpectedToken[]): Observation[] {
  const scanner = createNsScanner(src);
  const out: Observation[] = [];
  while (scanner.next()) {
    const written = tokens[out.length]?.attrs ?? [];
    out.push({
      kind: scanner.kind,
      start: scanner.start,
      end: scanner.end,
      raw: src.slice(scanner.start, scanner.end),
      name: scanner.name,
      ns: scanner.ns,
      local: scanner.local,
      depth: scanner.depth,
      text: scanner.text(),
      attrs: scanner.attrs().map((attr) => ({
        name: attr.name,
        raw: src.slice(attr.start, attr.end),
        value: attr.value,
      })),
      byName: written.map((attr) => scanner.attr(attr.name)),
      byNamespace: written.map((attr) => scanner.attrNs(attr.ns, attr.local)),
    });
  }
  return out;
}

const SEEDS = Array.from({ length: 600 }, (_, index) => index + 1);

describe('random well-formed documents', () => {
  it.each([
    ['anything the scanner accepts', false],
    ['only what a conforming parser accepts', true],
  ])('createNsScanner reports what the generator wrote: %s', (_label, strict) => {
    for (const seed of SEEDS) {
      const { src, tokens } = randomDocument(seed, strict);
      expect(observed(src, tokens), `seed ${seed}`).toEqual(expected(tokens));
    }
  });

  it('createScanner tiles the input with the same tokens', () => {
    for (const seed of SEEDS) {
      const { src, tokens } = randomDocument(seed);
      const scanner = createScanner(src);
      const seen: string[] = [];
      let joined = '';
      let end = 0;
      while (scanner.next()) {
        expect(scanner.start, `seed ${seed}`).toBe(end);
        end = scanner.end;
        joined += src.slice(scanner.start, scanner.end);
        seen.push(`${scanner.kind} ${scanner.name} ${src.slice(scanner.start, scanner.end)}`);
      }
      expect(joined, `seed ${seed}`).toBe(src);
      expect(seen, `seed ${seed}`).toEqual(tokens.map((token) => `${token.kind} ${token.name} ${token.raw}`));
    }
  });

  it('parseXml builds the tree the generator wrote', () => {
    for (const seed of SEEDS) {
      const { src, tokens } = randomDocument(seed);
      expect(parseXml(src), `seed ${seed}`).toEqual(expectedTree(tokens));
    }
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseXml } from '../src/index';
import { digest } from './support/canonical';
import { randomDocument } from './support/random-xml';

describe('parseXml', () => {
  it('builds a tree of elements with their attributes and text', () => {
    const root = parseXml(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://example.com/type" Target="word/document.xml"/>' +
        '<Relationship Id="rId2" Type="http://example.com/other" Target="https://example.com/?a=1&amp;b=2" TargetMode="External"/>' +
        '</Relationships>',
    );
    const ns = 'http://schemas.openxmlformats.org/package/2006/relationships';
    expect(root).toEqual({
      name: 'Relationships',
      local: 'Relationships',
      ns,
      attrs: { xmlns: ns },
      text: '',
      children: [
        {
          name: 'Relationship',
          local: 'Relationship',
          ns,
          attrs: { Id: 'rId1', Type: 'http://example.com/type', Target: 'word/document.xml' },
          text: '',
          children: [],
        },
        {
          name: 'Relationship',
          local: 'Relationship',
          ns,
          attrs: {
            Id: 'rId2',
            Type: 'http://example.com/other',
            Target: 'https://example.com/?a=1&b=2',
            TargetMode: 'External',
          },
          text: '',
          children: [],
        },
      ],
    });
  });

  it('keeps names as written and resolves them by scope', () => {
    const root = parseXml('<cp:coreProperties xmlns:cp="urn:cp" xmlns:dc="urn:dc"><dc:title>T</dc:title><x xmlns="urn:x"/></cp:coreProperties>');
    expect([root.name, root.local, root.ns]).toEqual(['cp:coreProperties', 'coreProperties', 'urn:cp']);
    expect(root.children.map((child) => [child.name, child.local, child.ns])).toEqual([
      ['dc:title', 'title', 'urn:dc'],
      ['x', 'x', 'urn:x'],
    ]);
    expect(root.attrs).toEqual({ 'xmlns:cp': 'urn:cp', 'xmlns:dc': 'urn:dc' });
  });

  it('joins the character data directly inside an element, CDATA included', () => {
    const root = parseXml('<a> one <b>inner</b>&amp; two<![CDATA[ <three> ]]><!-- no --><?no?>four\r\n</a>');
    expect(root.text).toBe(' one & two <three> four\n');
    expect(root.children.map((child) => child.text)).toEqual(['inner']);
  });

  it('drops comments, processing instructions and the DOCTYPE', () => {
    const root = parseXml(
      '\uFEFF<?xml version="1.0"?>\n<!-- before --><!DOCTYPE a [<!ENTITY e "v">]>\n<?pi before?>' +
        '<a><!-- in --><b/><?pi in?></a>\n<!-- after --><?pi after?>\n',
    );
    expect(root).toEqual({
      name: 'a',
      local: 'a',
      ns: '',
      attrs: {},
      text: '',
      children: [{ name: 'b', local: 'b', ns: '', attrs: {}, text: '', children: [] }],
    });
  });

  it('holds attributes in an object without a prototype', () => {
    const { attrs } = parseXml('<a constructor="c" __proto__="p" toString="t"/>');
    expect(Object.getPrototypeOf(attrs)).toBeNull();
    expect(Object.keys(attrs)).toEqual(['constructor', '__proto__', 'toString']);
    expect(attrs.__proto__).toBe('p');
    expect(parseXml('<a/>').attrs.constructor).toBeUndefined();
  });

  it('gives a tree that structured cloning carries to another thread', () => {
    const root = parseXml('<a x="1"><b>t</b></a>');
    expect(structuredClone(root)).toEqual(root);
  });

  it('parses a document nested deeper than a call stack would allow', () => {
    const depth = 100_000;
    let node = parseXml(`${'<a>'.repeat(depth)}x${'</a>'.repeat(depth)}`);
    let levels = 1;
    while (node.children.length > 0) {
      node = node.children[0];
      levels++;
    }
    expect(levels).toBe(depth);
    expect(node.text).toBe('x');
  });
});

describe('parseXml compared with lxml', () => {
  /**
   * lxml's reading of randomDocument(seed, true) for each seed, as a digest of the canonical form
   * in support/canonical.ts. Made with scripts/compare-with-lxml.ts in its "digests" mode; it has
   * to be made again whenever the generator changes what it writes for a seed.
   */
  const digests = JSON.parse(
    readFileSync(new URL('./fixtures/random-digests.json', import.meta.url), 'utf8'),
  ) as Record<string, string>;

  it('reads generated documents the same way', () => {
    expect(Object.keys(digests)).toHaveLength(300);
    for (const [seed, expected] of Object.entries(digests)) {
      const { src } = randomDocument(Number(seed), true);
      expect(digest(parseXml(src)), `seed ${seed}`).toBe(expected);
    }
  });
});

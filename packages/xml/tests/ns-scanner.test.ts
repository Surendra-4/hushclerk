import { describe, expect, it } from 'vitest';
import { createNsScanner, type NsScanner } from '../src/index';

const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/** One line per tag: kind, namespace, local name and depth. */
function tags(src: string): string[] {
  const scanner = createNsScanner(src);
  const out: string[] = [];
  while (scanner.next()) {
    if (scanner.name !== '') out.push(`${scanner.kind} {${scanner.ns}}${scanner.local} ${scanner.depth}`);
  }
  return out;
}

/** Advances to the start tag of the first element with the given qualified name. */
function seek(src: string, name: string): NsScanner {
  const scanner = createNsScanner(src);
  while (scanner.next()) {
    if ((scanner.kind === 'open' || scanner.kind === 'empty') && scanner.name === name) return scanner;
  }
  throw new Error(`no <${name}> in ${src}`);
}

describe('createNsScanner: element names', () => {
  it('resolves prefixes and the default namespace', () => {
    const src =
      '<w:document xmlns:w="urn:w" xmlns="urn:default"><w:body><p/><w:p></w:p></w:body></w:document>';
    expect(tags(src)).toEqual([
      'open {urn:w}document 1',
      'open {urn:w}body 2',
      'empty {urn:default}p 3',
      'open {urn:w}p 3',
      'close {urn:w}p 3',
      'close {urn:w}body 2',
      'close {urn:w}document 1',
    ]);
  });

  it('matches elements whatever prefix the producer chose', () => {
    const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    for (const src of [
      `<w:document xmlns:w="${word}"><w:body/></w:document>`,
      `<ns0:document xmlns:ns0="${word}"><ns0:body/></ns0:document>`,
      `<document xmlns="${word}"><body/></document>`,
      `<document xmlns="${word}"><x:body xmlns:x="${word}"/></document>`,
    ]) {
      expect(tags(src)).toEqual([`open {${word}}document 1`, `empty {${word}}body 2`, `close {${word}}document 1`]);
    }
  });

  it('keeps a declaration on an inner element to that element', () => {
    expect(tags('<a><b xmlns:p="urn:1" xmlns="urn:d"><p:c/><d/></b><p:e/><f/></a>')).toEqual([
      'open {}a 1',
      'open {urn:d}b 2',
      'empty {urn:1}c 3',
      'empty {urn:d}d 3',
      'close {urn:d}b 2',
      'empty {}e 2',
      'empty {}f 2',
      'close {}a 1',
    ]);
  });

  it('lets an inner element rebind a prefix and gives the outer binding back afterwards', () => {
    expect(tags('<p:a xmlns:p="urn:1"><p:b xmlns:p="urn:2"><p:c/></p:b><p:d/></p:a>')).toEqual([
      'open {urn:1}a 1',
      'open {urn:2}b 2',
      'empty {urn:2}c 3',
      'close {urn:2}b 2',
      'empty {urn:1}d 2',
      'close {urn:1}a 1',
    ]);
  });

  it('takes the default namespace away with xmlns=""', () => {
    expect(tags('<a xmlns="urn:1"><b xmlns=""><c/></b><d/></a>')).toEqual([
      'open {urn:1}a 1',
      'open {}b 2',
      'empty {}c 3',
      'close {}b 2',
      'empty {urn:1}d 2',
      'close {urn:1}a 1',
    ]);
  });

  it('applies the declarations of an empty tag to that tag only', () => {
    expect(tags('<a><p:b xmlns:p="urn:1"/><p:c/><d xmlns="urn:2"/><e/></a>')).toEqual([
      'open {}a 1',
      'empty {urn:1}b 2',
      'empty {}c 2',
      'empty {urn:2}d 2',
      'empty {}e 2',
      'close {}a 1',
    ]);
  });

  it('reads a declaration wherever it stands among the attributes', () => {
    expect(tags(`<p:a p:x="1" y='2' xmlns:p = 'urn:1' z="3"/>`)).toEqual(['empty {urn:1}a 1']);
  });

  it('decodes references in a namespace name', () => {
    expect(tags('<a xmlns="urn:x?a=1&amp;b=&#50;"/>')).toEqual(['empty {urn:x?a=1&b=2}a 1']);
  });

  it('gives the namespace "" to a prefix nobody declared, and still splits the name', () => {
    expect(tags('<a><p:b><p:c/></p:b></a>')).toEqual([
      'open {}a 1',
      'open {}b 2',
      'empty {}c 3',
      'close {}b 2',
      'close {}a 1',
    ]);
  });

  it('knows the xml prefix without a declaration', () => {
    expect(tags('<xml:a/>')).toEqual([`empty {${XML_NS}}a 1`]);
  });

  it('does not take an attribute that merely starts with "xmlns" for a declaration', () => {
    expect(tags('<a xmlnsfoo="urn:1" xmlns:="urn:2"><b/></a>')).toEqual(['open {}a 1', 'empty {}b 2', 'close {}a 1']);
  });

  it('leaves ns and local empty on tokens that are not tags, at the depth of their parent', () => {
    const scanner = createNsScanner('<?xml version="1.0"?><!-- c --><a xmlns="urn:1">t<b>u<![CDATA[v]]></b><?p?></a>\n');
    const seen: string[] = [];
    while (scanner.next()) {
      if (scanner.name === '') seen.push(`${scanner.kind} {${scanner.ns}}${scanner.local} ${scanner.depth}`);
    }
    expect(seen).toEqual(['pi {} 0', 'comment {} 0', 'text {} 1', 'text {} 2', 'cdata {} 2', 'pi {} 1', 'text {} 0']);
  });

  it('follows nesting far deeper than a call stack would', () => {
    const depth = 200_000;
    const scanner = createNsScanner(`${'<a xmlns="urn:1">'.repeat(depth)}${'</a>'.repeat(depth)}`);
    let deepest = 0;
    let last = 0;
    while (scanner.next()) {
      deepest = Math.max(deepest, scanner.depth);
      last = scanner.depth;
      if (scanner.ns !== 'urn:1') throw new Error(`lost the namespace at depth ${scanner.depth}`);
    }
    expect(deepest).toBe(depth);
    expect(last).toBe(1);
  });

  it('resolves among thousands of declared prefixes, and through rebinding', () => {
    const count = 5000;
    const declarations = Array.from({ length: count }, (_, index) => `xmlns:p${index}="urn:${index}"`).join(' ');
    const body = Array.from({ length: count }, (_, index) =>
      index % 3 === 0
        ? `<p${index}:a xmlns:p${index}="urn:inner"><p${index}:b/></p${index}:a><p${index}:c/>`
        : `<p${index}:c/>`,
    ).join('');
    const scanner = createNsScanner(`<root ${declarations}>${body}</root>`);
    const wrong: string[] = [];
    while (scanner.next()) {
      if (scanner.name === 'root') continue;
      const index = scanner.name.slice(1, scanner.name.indexOf(':'));
      const expected = scanner.local === 'c' ? `urn:${index}` : 'urn:inner';
      if (scanner.ns !== expected) wrong.push(`${scanner.kind} ${scanner.name}: ${scanner.ns}`);
    }
    expect(wrong).toEqual([]);
  });

  it('resolves names that all share one hash', () => {
    // Every string built from the pairs "Aa" and "BB" has the same multiply-by-31 hash as the
    // others of its length: 128 names that all want the same place in the scanner's name table.
    const names = Array.from({ length: 128 }, (_, bits) =>
      Array.from({ length: 7 }, (_unused, pair) => ((bits >> pair) & 1 ? 'BB' : 'Aa')).join(''),
    );
    const body = names.map((name) => `<p:${name}><${name}/></p:${name}>`).join('');
    const scanner = createNsScanner(`<root xmlns:p="urn:p" xmlns="urn:d">${body}${body}</root>`);
    const seen: string[] = [];
    while (scanner.next()) {
      if (scanner.kind !== 'text' && scanner.local !== 'root') {
        seen.push(`${scanner.kind} ${scanner.name} {${scanner.ns}}${scanner.local} ${scanner.depth}`);
      }
    }
    const expected = names.flatMap((name) => [
      `open p:${name} {urn:p}${name} 2`,
      `empty ${name} {urn:d}${name} 3`,
      `close p:${name} {urn:p}${name} 2`,
    ]);
    expect(seen).toEqual([...expected, ...expected]);
  });

  it('still resolves names once a document has more distinct names than it shares', () => {
    // 6000 distinct names is past what the scanner keeps one shared string for.
    const names = Array.from({ length: 6000 }, (_, index) => (index % 2 === 0 ? `p:n${index}` : `n${index}`));
    const body = names.map((name) => `<${name}><${name}/></${name}>`).join('');
    const src = `<root xmlns:p="urn:p" xmlns="urn:d">${body}${body}</root>`;
    const scanner = createNsScanner(src);
    const seen: string[] = [];
    while (scanner.next()) {
      if (scanner.kind === 'empty') seen.push(`${scanner.name} {${scanner.ns}}${scanner.local} ${scanner.depth}`);
    }
    const expected = names.map((name) =>
      name.startsWith('p:') ? `${name} {urn:p}${name.slice(2)} 3` : `${name} {urn:d}${name} 3`,
    );
    expect(seen).toEqual([...expected, ...expected]);
  });
});

describe('createNsScanner: attrNs', () => {
  it('finds attributes by namespace and local name', () => {
    const scanner = seek('<a xmlns:w="urn:w" xmlns:r="urn:r"><w:p w:val="1" r:id="rId7" val="2"/></a>', 'w:p');
    expect(scanner.attrNs('urn:w', 'val')).toBe('1');
    expect(scanner.attrNs('urn:r', 'id')).toBe('rId7');
    expect(scanner.attrNs('', 'val')).toBe('2');
    expect(scanner.attrNs('urn:r', 'val')).toBeUndefined();
    expect(scanner.attrNs('urn:w', 'id')).toBeUndefined();
    expect(scanner.attrNs('urn:w', 'va')).toBeUndefined();
    expect(scanner.attrNs('urn:w', 'value')).toBeUndefined();
  });

  it('puts an attribute without a prefix in no namespace, whatever the default namespace is', () => {
    const scanner = seek('<a xmlns="urn:d" val="1"/>', 'a');
    expect(scanner.ns).toBe('urn:d');
    expect(scanner.attrNs('', 'val')).toBe('1');
    expect(scanner.attrNs('urn:d', 'val')).toBeUndefined();
  });

  it('uses declarations made on the same tag, also after the attribute', () => {
    const scanner = seek('<a><b p:x="1" xmlns:p="urn:1"/></a>', 'b');
    expect(scanner.attrNs('urn:1', 'x')).toBe('1');
  });

  it('follows a prefix that an inner element rebinds', () => {
    const src = '<a xmlns:p="urn:1" p:x="outer"><b xmlns:p="urn:2" p:x="inner"/><c p:x="again"/></a>';
    expect(seek(src, 'a').attrNs('urn:1', 'x')).toBe('outer');
    expect(seek(src, 'b').attrNs('urn:2', 'x')).toBe('inner');
    expect(seek(src, 'b').attrNs('urn:1', 'x')).toBeUndefined();
    expect(seek(src, 'c').attrNs('urn:1', 'x')).toBe('again');
    expect(seek(src, 'c').attrNs('urn:2', 'x')).toBeUndefined();
  });

  it('finds xml:space and xml:lang', () => {
    const scanner = seek('<t xml:space="preserve" xml:lang="en-GB"> x </t>', 't');
    expect(scanner.attrNs(XML_NS, 'space')).toBe('preserve');
    expect(scanner.attrNs(XML_NS, 'lang')).toBe('en-GB');
    expect(scanner.attrNs('', 'space')).toBeUndefined();
  });

  it('decodes the value it returns', () => {
    const scanner = seek('<a xmlns:p="urn:1" p:x="a &amp; b&#10;c\td"/>', 'a');
    expect(scanner.attrNs('urn:1', 'x')).toBe('a & b\nc d');
  });

  it('treats the attributes of an unbound prefix as having no namespace', () => {
    expect(seek('<a p:x="1"/>', 'a').attrNs('', 'x')).toBe('1');
  });

  it('has nothing to find on a closing tag or on text', () => {
    const scanner = createNsScanner('<a x="1">t</a>');
    scanner.next();
    expect(scanner.attrNs('', 'x')).toBe('1');
    scanner.next();
    expect(scanner.attrNs('', 'x')).toBeUndefined();
    scanner.next();
    expect(scanner.attrNs('', 'x')).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { createScanner, type XmlScanner, type XmlTokenKind } from '../src/index';

interface Token {
  kind: XmlTokenKind;
  raw: string;
  name: string;
}

function tokens(src: string): Token[] {
  const scanner = createScanner(src);
  const out: Token[] = [];
  while (scanner.next()) {
    out.push({ kind: scanner.kind, raw: src.slice(scanner.start, scanner.end), name: scanner.name });
  }
  return out;
}

function kinds(src: string): string[] {
  return tokens(src).map((token) => `${token.kind}:${token.raw}`);
}

/** Advances to the first token of the given kind. */
function seek(src: string, kind: XmlTokenKind): XmlScanner {
  const scanner = createScanner(src);
  while (scanner.next()) {
    if (scanner.kind === kind) return scanner;
  }
  throw new Error(`no ${kind} token in ${src}`);
}

describe('createScanner: tokens', () => {
  it('splits a document into every kind of token', () => {
    const src =
      '<?xml version="1.0"?>\n<!DOCTYPE a>\n<a x="1"><!-- c --><b/>text<![CDATA[<raw>]]><?pi data?></a>\n';
    expect(kinds(src)).toEqual([
      'pi:<?xml version="1.0"?>',
      'text:\n',
      'doctype:<!DOCTYPE a>',
      'text:\n',
      'open:<a x="1">',
      'comment:<!-- c -->',
      'empty:<b/>',
      'text:text',
      'cdata:<![CDATA[<raw>]]>',
      'pi:<?pi data?>',
      'close:</a>',
      'text:\n',
    ]);
  });

  it('names tags and nothing else', () => {
    const src = '<w:p a="1"><w:r/>x<!--c--><?p?></w:p >';
    expect(tokens(src).map((token) => token.name)).toEqual(['w:p', 'w:r', '', '', '', 'w:p']);
  });

  it('gives no tokens for empty input and keeps returning false at the end', () => {
    const empty = createScanner('');
    expect(empty.next()).toBe(false);
    const scanner = createScanner('<a/>');
    expect(scanner.next()).toBe(true);
    expect(scanner.next()).toBe(false);
    expect(scanner.next()).toBe(false);
  });

  it('tiles the input', () => {
    const src =
      '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\r\n<r:root xmlns:r="urn:r" a = \'x>y\'\n b="&lt;">' +
      ' lead <i/> a &amp; b <![CDATA[ ]] > ]]> tail </r:root>\n<!-- end -->';
    expect(tokens(src).map((token) => token.raw).join('')).toBe(src);
  });

  it('tolerates a leading byte-order mark as text', () => {
    expect(kinds('\uFEFF<a/>')).toEqual(['text:\uFEFF', 'empty:<a/>']);
  });

  it('lets attribute values hold ">" and the other quote', () => {
    expect(kinds(`<a x="1>2" y='"/>'/><b/>`)).toEqual([`empty:<a x="1>2" y='"/>'/>`, 'empty:<b/>']);
  });

  it('accepts white space around "=" and before the end of a tag', () => {
    expect(kinds('<a\n\tx = "1"\r\n y\t=\t\'2\' ></a\n>')).toEqual([
      'open:<a\n\tx = "1"\r\n y\t=\t\'2\' >',
      'close:</a\n>',
    ]);
  });

  it('ends a comment at the first "-->"', () => {
    expect(kinds('<!--a--><!---> b --><!----><a/>')).toEqual([
      'comment:<!--a-->',
      'comment:<!---> b -->',
      'comment:<!---->',
      'empty:<a/>',
    ]);
  });

  it('ends a CDATA section at the first "]]>"', () => {
    expect(kinds('<a><![CDATA[x]]]]><![CDATA[>]]></a>')).toEqual([
      'open:<a>',
      'cdata:<![CDATA[x]]]]>',
      'cdata:<![CDATA[>]]>',
      'close:</a>',
    ]);
  });

  it('reads a DOCTYPE with an internal subset as one token', () => {
    const doctype =
      `<!DOCTYPE doc SYSTEM "a>b.dtd" [\n` +
      `  <!ENTITY e "]>'">\n` +
      `  <!ENTITY f ']>"'>\n` +
      `  <!-- ]> " ' -->\n` +
      `  <?pi ]> ' ?>\n` +
      `  <!ELEMENT doc (#PCDATA)>\n` +
      `] >`;
    expect(kinds(`${doctype}<doc/>`)).toEqual([`doctype:${doctype}`, 'empty:<doc/>']);
  });

  it('reads names outside ASCII', () => {
    expect(tokens('<größe maß="1"><名前/></größe>').map((token) => token.name)).toEqual([
      'größe',
      '名前',
      'größe',
    ]);
  });

  it('reads every kind of character a name may hold', () => {
    // A middle dot, a combining accent and an undertie may continue a name; a letter beyond the
    // basic plane may start one.
    const names = ['a·b', 'e\u0301te\u0301', 'a\u203Fb', '\u{20000}\u{2A6D6}', 'Ωmega', 'a-b.c_d:e9', '_', ':x'];
    const src = names.map((name) => `<${name} ${name}="1"></${name}>`).join('');
    const scanner = createScanner(src);
    const seen: string[] = [];
    while (scanner.next()) {
      seen.push(scanner.name);
      if (scanner.kind === 'open') expect(scanner.attrs().map((attr) => attr.name)).toEqual([scanner.name]);
    }
    expect(seen).toEqual(names.flatMap((name) => [name, name]));
  });

  it.each([
    '<?xml version="1.0"?>',
    "<?xml version='1.0' encoding='utf-8'?>",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<?xml version = "1.1"\n\tstandalone = \'no\' ?>',
    // Not a version number by the letter of the grammar, but libxml2 reads it.
    '<?xml version="1."?>',
  ])('reads the XML declaration %s', (declaration) => {
    expect(kinds(`${declaration}<a/>`)).toEqual([`pi:${declaration}`, 'empty:<a/>']);
    expect(kinds(`\uFEFF${declaration}<a/>`)).toEqual(['text:\uFEFF', `pi:${declaration}`, 'empty:<a/>']);
  });

  it('tells apart names that share a hash', () => {
    // "Aa" and "BB" collide under the usual multiply-by-31 string hash, and so do their combinations.
    const names = ['Aa', 'BB', 'AaAa', 'BBBB', 'AaBB', 'BBAa', 'Aa', 'BBAa', 'BB'];
    const src = names.map((name) => `<${name}/>`).join('');
    expect(tokens(src).map((token) => token.name)).toEqual(names);
  });

  it('keeps text that is not followed by markup', () => {
    expect(kinds('<a/>trailing text that is longer than the short-text fast path')).toEqual([
      'empty:<a/>',
      'text:trailing text that is longer than the short-text fast path',
    ]);
  });
});

describe('createScanner: attributes', () => {
  it('finds attributes by qualified name', () => {
    const scanner = seek('<a w:val="1" val="2" w:value="3"/>', 'empty');
    expect(scanner.attr('val')).toBe('2');
    expect(scanner.attr('w:val')).toBe('1');
    expect(scanner.attr('w:value')).toBe('3');
    expect(scanner.attr('w:va')).toBeUndefined();
    expect(scanner.attr('value')).toBeUndefined();
  });

  it('lists attributes in source order with the raw range of each value', () => {
    const src = `<a first="1 &lt; 2"  second = 'two' third=""/>`;
    const scanner = seek(src, 'empty');
    const attrs = scanner.attrs();
    expect(attrs.map((attr) => [attr.name, attr.value])).toEqual([
      ['first', '1 < 2'],
      ['second', 'two'],
      ['third', ''],
    ]);
    expect(attrs.map((attr) => src.slice(attr.start, attr.end))).toEqual(['1 &lt; 2', 'two', '']);
  });

  it('decodes references in values', () => {
    const scanner = seek(`<a v="&amp;&lt;&gt;&quot;&apos;&#65;&#x1F600;&unknown;&"/>`, 'empty');
    expect(scanner.attr('v')).toBe(`&<>"'A\u{1F600}&unknown;&`);
  });

  it('turns literal white space in a value into spaces, but not white space written as references', () => {
    const scanner = seek('<a v="a\tb\nc\r\nd\re&#9;&#10;&#13;"/>', 'empty');
    expect(scanner.attr('v')).toBe('a b c d e\t\n\r');
  });

  it('has no attributes on tokens that are not start tags', () => {
    const scanner = createScanner('<a x="1">t</a>');
    scanner.next();
    expect(scanner.attr('x')).toBe('1');
    scanner.next();
    expect(scanner.attr('x')).toBeUndefined();
    expect(scanner.attrs()).toEqual([]);
    scanner.next();
    expect(scanner.attr('x')).toBeUndefined();
    expect(scanner.attrs()).toEqual([]);
  });

  it('reads tags with more attributes than its initial capacity', () => {
    const names = Array.from({ length: 300 }, (_, index) => `a${index}`);
    const src = `<e ${names.map((name, index) => `${name}="${index}"`).join(' ')}/>`;
    const scanner = seek(src, 'empty');
    expect(scanner.attrs().map((attr) => attr.name)).toEqual(names);
    expect(scanner.attr('a299')).toBe('299');
  });
});

describe('createScanner: text', () => {
  it('decodes references in text', () => {
    expect(seek('<a>1 &lt; 2 &amp;&amp; 3 &gt; 2 &#169; &#xA9; &nbsp; & </a>', 'text').text()).toBe(
      '1 < 2 && 3 > 2 \u00A9 \u00A9 &nbsp; & ',
    );
  });

  it('returns the content of a CDATA section untouched', () => {
    expect(seek('<a><![CDATA[<b> &amp; ]] ]]></a>', 'cdata').text()).toBe('<b> &amp; ]] ');
  });

  it('reports line ends the way a parser does', () => {
    expect(seek('<a>one\r\ntwo\rthree\nfour&#13;\n</a>', 'text').text()).toBe(
      'one\ntwo\nthree\nfour\r\n',
    );
    expect(seek('<a><![CDATA[one\r\ntwo\r]]></a>', 'cdata').text()).toBe('one\ntwo\n');
  });

  it('has no text on tags', () => {
    expect(seek('<a>t</a>', 'open').text()).toBe('');
  });
});

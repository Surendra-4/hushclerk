import { describe, expect, it } from 'vitest';
import { createScanner, decodeEntities, escapeAttr, escapeText } from '../src/index';

describe('decodeEntities', () => {
  it.each([
    ['&lt;&gt;&amp;&quot;&apos;', `<>&"'`],
    ['a &lt; b &amp;&amp; c &gt; d', 'a < b && c > d'],
    ['&#65;&#x41;&#x6a;&#x6A;&#0065;&#x00041;', 'AAjjAA'],
    ['&#9;&#10;&#13;', '\t\n\r'],
    ['&#128512;&#x1F600;&#x1f600;', '😀😀😀'],
    ['&#x10FFFF;', '\u{10FFFF}'],
    ['&amp;lt;', '&lt;'],
    ['&amp;#65;', '&#65;'],
    ['x&lt;', 'x<'],
    ['&lt;x', '<x'],
    ['', ''],
    ['no references at all', 'no references at all'],
  ])('resolves %j', (raw, decoded) => {
    expect(decodeEntities(raw)).toBe(decoded);
  });

  it('resolves a reference to any code point, also ones XML does not allow', () => {
    expect(decodeEntities('&#0;&#1;&#x1F;&#xFFFE;')).toBe('\u0000\u0001\u001F\uFFFE');
    expect(decodeEntities('&#xD83D;&#xDE00;')).toBe('😀');
  });

  it.each([
    '&',
    '&;',
    '& ',
    'AT&T',
    '&nbsp;',
    '&unknown;',
    '&LT;',
    '&lt',
    '&lt ;',
    '&#;',
    '&#x;',
    '&#xZZ;',
    '&#12a;',
    '&#-1;',
    '&# 65;',
    '&#65',
    '&#X41;',
    '&#1114112;',
    '&#x110000;',
    '&#99999999999999999999;',
    '&&&',
    'a&b;c',
  ])('leaves %j exactly as written', (raw) => {
    expect(decodeEntities(raw)).toBe(raw);
  });

  it('resolves what it can around what it cannot', () => {
    expect(decodeEntities('&&amp;&nbsp;&lt;&#;&#65;&')).toBe('&&&nbsp;<&#;A&');
  });

  it('does not touch line ends or white space', () => {
    expect(decodeEntities('a\r\nb\rc\td&#13;')).toBe('a\r\nb\rc\td\r');
  });
});

describe('escapeText', () => {
  it.each([
    ['a < b && c > d', 'a &lt; b &amp;&amp; c &gt; d'],
    ['"quotes" and \'apostrophes\' stay', '"quotes" and \'apostrophes\' stay'],
    ['tab\tand\nline feed stay', 'tab\tand\nline feed stay'],
    ['carriage\rreturn\r\n', 'carriage&#13;return&#13;\n'],
    [']]>', ']]&gt;'],
    ['é 日本語 😀 \u00A0\u0085\u2028\uFFFD\uE000', 'é 日本語 😀 \u00A0\u0085\u2028\uFFFD\uE000'],
    ['', ''],
  ])('escapes %j', (text, escaped) => {
    expect(escapeText(text)).toBe(escaped);
  });

  it('drops the characters XML 1.0 cannot carry', () => {
    const controls = Array.from({ length: 32 }, (_, code) => String.fromCharCode(code)).join('');
    expect(escapeText(`a${controls}b`)).toBe('a\t\n&#13;b');
    expect(escapeText('a\uFFFEb\uFFFFc')).toBe('abc');
    expect(escapeText('\u007F\u0080\u009F')).toBe('\u007F\u0080\u009F');
  });

  it('drops unpaired surrogates and keeps pairs', () => {
    expect(escapeText('a\uD83Db')).toBe('ab');
    expect(escapeText('a\uDE00b')).toBe('ab');
    expect(escapeText('\uDE00\uD83D')).toBe('');
    expect(escapeText('\uD83D\uD83D\uDE00\uDE00')).toBe('\uD83D\uDE00');
    expect(escapeText('a\uD83D')).toBe('a');
    expect(escapeText('\u{1F600}\u{10FFFF}\u{10000}')).toBe('\u{1F600}\u{10FFFF}\u{10000}');
  });
});

describe('escapeAttr', () => {
  it.each([
    ['a < b && c > d', 'a &lt; b &amp;&amp; c &gt; d'],
    ['say "hi"', 'say &quot;hi&quot;'],
    ["it's", "it's"],
    ['tab\tline\nreturn\r', 'tab&#9;line&#10;return&#13;'],
    ['', ''],
  ])('escapes %j', (text, escaped) => {
    expect(escapeAttr(text)).toBe(escaped);
  });

  it('drops what escapeText drops', () => {
    expect(escapeAttr('a\u0000\u000B\uFFFE\uD800b')).toBe('ab');
  });
});

describe('escaping and scanning', () => {
  const PIECES = [
    'a', 'B', '7', ' ', '  ', '\t', '\n', '\r', '\r\n', '&', '<', '>', '"', "'", ';', '#', '&amp;', '&#13;',
    '&lt;', ']]>', '--', 'é', '日本語', '😀', '\u00A0', '\u2028', '\uFEFF', '\uFFFD', '\u0000', '\u000B',
    '\u001F', '\uFFFE', '\uFFFF', '\uD83D', '\uDE00',
  ];

  /** The characters XML 1.0 can carry, which is what must come back. */
  function carried(text: string): string {
    return Array.from(text)
      .filter((char) => /^[\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]$/u.test(char))
      .join('');
  }

  it('reads back exactly the text that was escaped, less what XML cannot carry', () => {
    let state = 12345;
    const next = (below: number): number => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return state % below;
    };
    for (let round = 0; round < 2000; round++) {
      let text = '';
      for (let count = next(12); count > 0; count--) text += PIECES[next(PIECES.length)];
      const src = `<a v="${escapeAttr(text)}">${escapeText(text)}</a>`;
      const scanner = createScanner(src);
      scanner.next();
      expect(scanner.attr('v'), JSON.stringify(text)).toBe(carried(text));
      scanner.next();
      const content = scanner.kind === 'text' ? scanner.text() : '';
      expect(content, JSON.stringify(text)).toBe(carried(text));
    }
  });
});

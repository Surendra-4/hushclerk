import { describe, expect, it } from 'vitest';
import { cleanDeclarations, cleanStyleSheet, declarationText, parseDeclarationText } from './css';
import { imageJudge } from './urls';

const LOGO = 'blob:https://hushclerk.example/0f6f5b6e-logo';
const judge = imageJudge(new Map([['logo@acme.example', LOGO]]));

function declarations(css: string): string {
  return declarationText(cleanDeclarations(css, judge).declarations);
}

describe('the declarations of a style attribute', () => {
  it('keeps ordinary declarations, with names in lower case and !important where it was', () => {
    expect(declarations('COLOR: #1f5edc; font: 12px/1.4 "Segoe UI", Arial ; margin:0 auto!important;')).toBe(
      'color: #1f5edc; font: 12px/1.4 "Segoe UI", Arial; margin: 0 auto !important',
    );
  });

  it('does not split at a semicolon inside quotes or brackets', () => {
    expect(declarations('font-family: "a;b"; width: calc(100% - (2px * 3))')).toBe(
      'font-family: "a;b"; width: calc(100% - (2px * 3))',
    );
  });

  it('shows a picture the message carries and one written into it, and rewrites both in quotes', () => {
    const data = 'data:image/png;base64,iVBORw0KGgo=';
    expect(declarations(`background: #fff url(cid:logo@acme.example) no-repeat; list-style-image: url('${data}')`)).toBe(
      `background: #fff url("${LOGO}") no-repeat; list-style-image: url("${data}")`,
    );
  });

  it.each([
    'background: url(https://tracker.example/pixel.gif)',
    'background: url("http://tracker.example/pixel.gif")',
    "background-image: url( '//tracker.example/pixel.gif' )",
    'BACKGROUND: URL(HTTPS://TRACKER.EXAMPLE/PIXEL.GIF)',
    'background: image-set("https://tracker.example/a.png" 1x)',
    'background: -webkit-image-set(url(https://tracker.example/a.png) 1x)',
    'background: cross-fade(url(https://tracker.example/a.png), red)',
    'cursor: url(https://tracker.example/c.cur), auto',
    'list-style: square url(https://tracker.example/b.gif)',
    'content: url(https://tracker.example/c.png)',
    'border-image: url(https://tracker.example/b.png) 30 round',
    'mask: url(https://tracker.example/m.svg)',
    '--bg: url(https://tracker.example/v.png)',
  ])('leaves out a declaration that would load from the internet, and counts it: %s', (css) => {
    const cleaned = cleanDeclarations(`color: red; ${css}; margin: 0`, judge);
    expect(declarationText(cleaned.declarations)).toBe('color: red; margin: 0');
    expect(cleaned.remote).toBe(1);
  });

  it.each([
    ['an escape that spells url(', 'background: u\\72l(https://tracker.example/p.gif)'],
    ['an escaped letter in a function name', 'background: \\69mage-set("https://tracker.example/a.png" 1x)'],
    ['backslashes for slashes', 'background: url(\\\\tracker.example\\pixel.gif)'],
    ['a comment inside a function name', 'background: u/**/rl(https://tracker.example/p.gif)'],
    ['a function this code does not know', 'background: fetch-me(https://tracker.example/p.gif)'],
    ['the image() function', 'background: image("https://tracker.example/p.gif")'],
    ['a picture drawn from another element', 'background: -moz-element(#secret)'],
    ['a url( that is never closed', 'background: url(https://tracker.example/p.gif'],
    ['a url() around quotes that do not pair up', 'background: url("https://tracker.example/p.gif)'],
    ['a picture the message does not carry', 'background: url(cid:missing@acme.example)'],
    ['a path on the sender\'s disk', 'background: url(file:///C:/Users/me/logo.png)'],
    ['a relative path', 'background: url(images/logo.png)'],
    ['an SVG written into the message', 'background: url(data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)'],
    ['a data: address that is not a picture', 'background: url(data:text/html;base64,PHNjcmlwdD4=)'],
    ['script for old Internet Explorer', 'width: expression(alert(1))'],
    ['a block inside a value', 'color: red } body { color: blue'],
    ['markup inside a value', 'content: "</style><script>alert(1)</script>"'],
  ])('leaves out %s', (_what, css) => {
    const kept = declarations(`color: red; ${css}`);
    expect(kept).not.toMatch(/tracker|url\(|expression|script|blue/i);
    expect(kept === 'color: red' || kept === '').toBe(true);
  });

  it('drops comments, and what follows a comment that never ends', () => {
    expect(declarations('color: /* was blue */ red; margin: 0 /* background: url(https://tracker.example/p.gif)')).toBe(
      'color: red; margin: 0',
    );
  });

  it('reads its own output back', () => {
    const text = declarations(`color: red !important; background: url(cid:logo@acme.example); font-family: "a;b"`);
    expect(parseDeclarationText(text)).toEqual([
      { name: 'color', value: 'red', important: true },
      { name: 'background', value: `url("${LOGO}")`, important: false },
      { name: 'font-family', value: '"a;b"', important: false },
    ]);
  });
});

describe('a style block', () => {
  it('keeps style rules, alone and under @media, and unwraps the HTML comment around them', () => {
    const sheet = `<!--
      /* Font Definitions */
      p.MsoNormal, li.MsoNormal { margin: 0cm; font-size: 11.0pt; font-family: "Calibri", sans-serif; }
      a:link { color: #0563C1; text-decoration: underline }
      @media (max-width: 600px) { .column { width: 100% !important } }
    -->`;
    expect(cleanStyleSheet(sheet, judge)).toEqual({
      css:
        'p.MsoNormal, li.MsoNormal { margin: 0cm; font-size: 11.0pt; font-family: "Calibri", sans-serif } ' +
        'a[data-href] { color: #0563C1; text-decoration: underline } ' +
        '@media (max-width: 600px) { .column { width: 100% !important } }',
      remote: 0,
    });
  });

  it.each([
    ['a:link', 'a[data-href]'],
    ['a:LINK:hover', 'a[data-href]:hover'],
    ['.x :any-link', '.x [data-href]'],
    ['a:-webkit-any-link', 'a[data-href]'],
    ['a:not(:link)', 'a:not([data-href])'],
    ['a[href]', 'a[data-href]'],
    ['a[ HREF ^= "tel:"]', 'a[ data-href ^= "tel:"]'],
    ['a:link[title=":link [href]"]', 'a[data-href][title=":link [href]"]'],
  ])('finds the links of a message where the frame keeps them: %s', (selector, renamed) => {
    expect(cleanStyleSheet(`${selector} { color: red }`, judge).css).toBe(`${renamed} { color: red }`);
  });

  it.each(['a:visited', '.link', 'a:link-like', 'a[hreflang]', "a[title=':link']"])(
    'leaves a selector alone that does not name links by their address: %s',
    (selector) => {
      expect(cleanStyleSheet(`${selector} { color: red }`, judge).css).toBe(`${selector} { color: red }`);
    },
  );

  it('leaves out imports, fonts and every other at-rule', () => {
    const sheet = `
      @charset "utf-8";
      @import url(https://fonts.example/css?family=Lato);
      @import "https://fonts.example/more.css" screen;
      @font-face { font-family: Lato; src: url(https://fonts.example/lato.woff2) }
      @keyframes spin { from { rotate: 0deg } to { rotate: 360deg } }
      @page { margin: 1cm }
      @namespace svg url(http://www.w3.org/2000/svg);
      p { color: red }`;
    expect(cleanStyleSheet(sheet, judge).css).toBe('p { color: red }');
  });

  it('leaves out what a rule would load from the internet and counts it, and keeps the rest of the rule', () => {
    const sheet = `
      .hero { background: url(https://tracker.example/hero.jpg); color: white }
      .logo { background-image: url(cid:LOGO@ACME.EXAMPLE) }
      @media screen { td { background: url(//tracker.example/cell.png) } }`;
    expect(cleanStyleSheet(sheet, judge)).toEqual({
      css: `.hero { color: white } .logo { background-image: url("${LOGO}") }`,
      remote: 2,
    });
  });

  it.each([
    ['a selector with a backslash', 'a\\:b { color: red }'],
    ['an @media condition that names an address', '@media url(https://tracker.example/x) { p { color: red } }'],
    ['rules nested deeper than mail programs write', '@media a { @media b { @media c { @media d { @media e { p { color: red } } } } } }'],
  ])('leaves out %s', (_what, sheet) => {
    expect(cleanStyleSheet(`${sheet} i { color: green }`, judge).css).toBe('i { color: green }');
  });

  it('is not fooled about where a rule ends by a brace or a comment mark inside quotes', () => {
    const sheet = 'a[title="}"] { color: red } b::after { content: "/*" } i { color: green }';
    expect(cleanStyleSheet(sheet, judge).css).toBe('a[title="}"] { color: red } i { color: green }');
  });

  it('closes a block that is still open at the end, as a browser does', () => {
    expect(cleanStyleSheet('p { color: red; margin: 0', judge).css).toBe('p { color: red; margin: 0 }');
  });

  it('gives nothing for a block with nothing to keep', () => {
    expect(cleanStyleSheet('@import url(https://fonts.example/a.css); p { }', judge)).toEqual({ css: '', remote: 0 });
  });
});

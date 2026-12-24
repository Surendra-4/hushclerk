import { describe, expect, it } from 'vitest';
import { FRAME_POLICY, FRAME_SANDBOX, assembleBody } from './body-document';

const LOGO = 'blob:https://hushclerk.example/0f6f5b6e-logo';
const inlineImages = new Map([['logo@acme.example', LOGO]]);

function assemble(html: string, styleSheets: string[] = []) {
  return assembleBody({ html, styleSheets, inlineImages });
}

/** What the frame's document holds between its own <body> tags, the opening tag included. */
function shown(html: string): string {
  const body = /<body[^>]*>[\s\S]*(?=<\/body><\/html>$)/.exec(assemble(html).srcdoc);
  if (body === null) throw new Error('The document has no body');
  return body[0];
}

describe('the frame around a message body', () => {
  it('lets nothing run and nothing load: no script permission, and a policy that allows only pictures already in the browser', () => {
    expect(FRAME_SANDBOX.split(' ')).not.toContain('allow-scripts');
    expect(FRAME_SANDBOX.split(' ')).not.toContain('allow-forms');
    expect(FRAME_SANDBOX.split(' ')).not.toContain('allow-popups');
    expect(FRAME_SANDBOX.split(' ')).not.toContain('allow-top-navigation');
    expect(FRAME_POLICY).toBe("default-src 'none'; img-src data: blob:; form-action 'none'; base-uri 'none'");
  });

  it('puts its own charset and policy before anything the message wrote', () => {
    const { srcdoc } = assemble('<html><head></head><body><p>Hello</p></body></html>');
    expect(srcdoc).toBe(
      '<!doctype html><html><head><meta charset="utf-8">' +
        `<meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}"></head>` +
        '<body><p>Hello</p></body></html>',
    );
  });

  it('is Unicode whatever charset the message claims', () => {
    const { srcdoc } = assemble(
      '<html><head><meta charset="iso-2022-jp"><meta http-equiv="Content-Type" content="text/html; charset=iso-2022-jp">' +
        '</head><body>会議のお知らせ</body></html>',
    );
    expect(srcdoc.match(/charset/g)).toHaveLength(1);
    expect(srcdoc).toContain('<meta charset="utf-8">');
    expect(srcdoc).toContain('<body>会議のお知らせ</body>');
  });
});

describe('a message body', () => {
  it('keeps text, layout and its own colours, and holds each style back for the page to apply', () => {
    expect(
      shown(
        '<html><head></head><body bgcolor="#ffffff" style="margin: 0"><p class="lead" style="color: red">Hello <b>world</b> &amp; ' +
          'all</p><table width="600" cellpadding="0"><tbody><tr><td align="center" colspan="2">a &lt; b</td></tr></tbody></table>' +
          '<font face="Arial" size="2" color="#333333">old</font><br><hr></body></html>',
      ),
    ).toBe(
      '<body bgcolor="#ffffff" data-style="margin: 0"><p class="lead" data-style="color: red">Hello <b>world</b> &amp; ' +
        'all</p><table width="600" cellpadding="0"><tbody><tr><td align="center" colspan="2">a &lt; b</td></tr></tbody></table>' +
        '<font face="Arial" size="2" color="#333333">old</font><br><hr>',
    );
  });

  it.each([
    ['a script element', '<p>one</p><script>alert(1)</script><p>two</p>'],
    ['a script in capitals', '<P>one</P><SCRIPT SRC="https://evil.example/x.js"></SCRIPT><P>two</P>'],
    ['a script that is never closed', '<p>one</p><p>two</p><script>alert(1)'],
    ['an event handler', '<p onclick="alert(1)">one</p><p onmouseover="alert(1)">two</p>'],
    ['an event handler on the body', '<html><body onload="alert(1)"><p>one</p><p>two</p></body></html>'],
    ['an error handler on a picture', '<p>one</p><img src="cid:missing" onerror="alert(1)"><p>two</p>'],
    ['a javascript: link', '<p>one</p><a href="javascript:alert(1)">x</a><p>two</p>'],
    ['a javascript: link in disguise', '<p>one</p><a href="  JaVa\tScRiPt:alert(1)">x</a><p>two</p>'],
    ['a vbscript: link', '<p>one</p><a href="vbscript:msgbox(1)">x</a><p>two</p>'],
    ['a data: link', '<p>one</p><a href="data:text/html,&lt;script&gt;alert(1)&lt;/script&gt;">x</a><p>two</p>'],
    ['a frame', '<p>one</p><iframe src="https://evil.example/" srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe><p>two</p>'],
    ['an SVG with a handler', '<p>one</p><svg onload="alert(1)"><script>alert(1)</script></svg><p>two</p>'],
    ['MathML', '<p>one</p><math><mtext><script>alert(1)</script></mtext></math><p>two</p>'],
    ['an object and an embed', '<p>one</p><object data="https://evil.example/x.swf"><embed src="https://evil.example/x.swf"></object><p>two</p>'],
    ['a refresh', '<meta http-equiv="refresh" content="0;url=https://evil.example/"><p>one</p><p>two</p>'],
    ['a base address', '<base href="https://evil.example/"><p>one</p><p>two</p>'],
    ['a style sheet link', '<link rel="stylesheet" href="https://evil.example/x.css"><p>one</p><p>two</p>'],
    ['a style element', '<style>@import url(https://evil.example/x.css);</style><p>one</p><p>two</p>'],
    ['markup inside a comment', '<p>one</p><!--[if mso]><script>alert(1)</script><![endif]--><p>two</p>'],
    ['a comment that is never closed', '<p>one</p><p>two</p><!-- <script>alert(1)</script>'],
    ['a template', '<p>one</p><template><script>alert(1)</script></template><p>two</p>'],
    ['a noscript fallback', '<p>one</p><noscript><img src="https://evil.example/p.gif"></noscript><p>two</p>'],
  ])('holds no script and nothing to run: %s', (_what, html) => {
    const body = shown(html);
    expect(body).not.toMatch(/<script|<iframe|<svg|<math|<object|<embed|<meta|<base|<link|<style|<template|<noscript/i);
    expect(body).not.toMatch(/\son[a-z]+=|javascript:|vbscript:|data:text|alert|evil\.example/i);
    expect(body.replace(/<[^>]*>/g, '')).toMatch(/^one.*two$/);
  });

  it.each([
    ['a picture', '<img src="https://tracker.example/pixel.gif" width="1" height="1">', '<img width="1" height="1">'],
    ['a picture with the scheme left off', '<img alt="logo" src="//tracker.example/logo.png">', '<img alt="logo">'],
    ['a picture behind line breaks', '<img src=" ht\ntps://tracker.example/p.gif ">', '<img>'],
    ['a choice of pictures', '<img srcset="https://tracker.example/a.png 1x, https://tracker.example/b.png 2x">', '<img>'],
    ['a table background', '<table background="http://tracker.example/bg.png"><tbody><tr><td>x</td></tr></tbody></table>', '<table><tbody><tr><td>x</td></tr></tbody></table>'],
    ['a background in a style', '<div style="color: red; background: url(https://tracker.example/bg.png)">x</div>', '<div data-style="color: red">x</div>'],
    ['a picture over an old file sharing path', '<img src="\\\\tracker.example\\share\\p.gif">', '<img>'],
  ])('holds nothing that loads from the internet, and says so: %s', (_what, html, expected) => {
    const result = assemble(`<html><head></head><body>${html}</body></html>`);
    expect(result.srcdoc).toContain(`<body>${expected}</body>`);
    expect(result.srcdoc).not.toContain('tracker.example');
    expect(result.remoteImages).toBe(1);
  });

  it('drops the media elements that would load something, along with what they hold', () => {
    const body = shown(
      '<p>one</p><video poster="https://tracker.example/p.jpg" src="https://tracker.example/v.mp4">no video</video>' +
        '<audio src="https://tracker.example/a.mp3"></audio><picture><source srcset="https://tracker.example/s.png">' +
        '<img src="https://tracker.example/i.png"></picture><p>two</p>',
    );
    expect(body).toBe('<body><p>one</p><img><p>two</p>');
  });

  it('shows the pictures the message carries, and the bitmaps written into it', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(
      shown(
        `<img src="cid:logo@acme.example" alt="Acme"><img src="CID:Logo%40ACME.example"><img src="${png}">` +
          '<td background="cid:logo@acme.example">x</td>',
      ),
    ).toBe(`<body><img src="${LOGO}" alt="Acme"><img src="${LOGO}"><img src="${png}"><td background="${LOGO}">x</td>`);
  });

  it.each([
    ['a picture the message names but does not carry', '<img src="cid:missing@acme.example">'],
    ['a picture on the sender\'s disk', '<img src="file:///C:/Users/me/logo.png">'],
    ['a relative address', '<img src="images/logo.png">'],
    ['an SVG written into the message', '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">'],
    ['a data: address that is not a picture', '<img src="data:text/html;base64,PHNjcmlwdD4=">'],
    ['a blob address of the message\'s own making', '<img src="blob:https://hushclerk.example/1234">'],
  ])('shows no picture for %s, and does not call it one from the internet', (_what, html) => {
    const result = assemble(html);
    expect(result.srcdoc).toContain('<body><img></body>');
    expect(result.remoteImages).toBe(0);
  });

  it('takes a form apart: the words stay, the controls and where they would send things go', () => {
    const body = shown(
      '<form action="https://collect.example/submit" method="post"><label>Name <input name="q" value="secret"></label>' +
        '<select name="s"><option>Alpha</option></select><textarea name="t">typed</textarea>' +
        '<button type="submit" formaction="https://collect.example/other">Send</button></form>',
    );
    expect(body).toBe('<body>Name Send');
  });

  it('gives a link nowhere to go, and keeps its address for the page to show', () => {
    expect(
      shown(
        '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener" ping="https://tracker.example/">web</a>' +
          '<a href="mailto:ada@example.com">mail</a><a href="tel:+441234567890">phone</a><a href="#notes">down</a>' +
          '<a name="notes" id="notes">Notes</a><a href="ftp://files.example/x">ftp</a><a href="/relative">relative</a>',
      ),
    ).toBe(
      '<body><a data-href="https://example.com/a?b=1&amp;c=2">web</a>' +
        '<a data-href="mailto:ada@example.com">mail</a><a data-href="tel:+441234567890">phone</a>' +
        '<a data-href="#notes">down</a><a name="notes" id="notes">Notes</a><a>ftp</a><a>relative</a>',
    );
  });

  it.each([
    ['a tab', 'https://good.example\t.evil.example/path', 'https://good.example.evil.example/path'],
    ['a line break', 'https://good.example/a\nb', 'https://good.example/ab'],
    ['spaces around it', '  https://good.example/  ', 'https://good.example/'],
    ['a name before the host', 'https://good.example@evil.example/', 'https://good.example@evil.example/'],
    ['letters of another alphabet', 'https://\u0430pple.example/', 'https://xn--pple-43d.example/'],
  ])('keeps an address as a browser would open it, not as it was written: %s', (_what, written, address) => {
    expect(shown(`<a href="${written}">x</a>`)).toBe(`<body><a data-href="${address}">x</a>`);
  });

  it('makes no link of an address that no browser could open', () => {
    expect(shown('<a href="https://exa mple/">x</a><a href="java\tscript:alert(1)">y</a>')).toBe('<body><a>x</a><a>y</a>');
  });

  it('does not let a message plant a link address or a style of its own where the page will look for them', () => {
    expect(shown('<p data-href="https://evil.example/" data-style="background: url(https://evil.example/x)">x</p>')).toBe(
      '<body><p>x</p>',
    );
  });

  it('lets only an anchor be named, so that nothing can stand in for a property of the document', () => {
    expect(shown('<img name="body" src="cid:logo@acme.example"><a name="top"></a><p name="forms">x</p>')).toBe(
      `<body><img src="${LOGO}"><a name="top"></a><p>x</p>`,
    );
  });

  it('shows markup that no browser would have written as the text it is', () => {
    expect(shown("<img src=x onerror=alert(1)><p title='a'>b</p> 1 < 2")).toBe(
      "<body>&lt;img src=x onerror=alert(1)>&lt;p title='a'>b</p> 1 &lt; 2",
    );
  });

  it('writes an attribute back so that it cannot end early', () => {
    expect(shown('<p title="say &quot;hi&quot; &amp; <wave>" class="a&lt;b">x</p>')).toBe(
      '<body><p title="say &quot;hi&quot; &amp; &lt;wave&gt;" class="a&lt;b">x</p>',
    );
  });

  it('cleans the style blocks it is given and counts what they would have loaded', () => {
    const result = assemble('<p class="note">x</p>', [
      '@import url(https://fonts.example/a.css); .note { color: red; background: url(https://tracker.example/n.png) }',
      '@font-face { font-family: X; src: url(https://fonts.example/x.woff2) }',
      '.logo { background: url(cid:logo@acme.example) }',
    ]);
    expect(result.styleSheets).toEqual(['.note { color: red }', `.logo { background: url("${LOGO}") }`]);
    expect(result.remoteImages).toBe(1);
  });
});

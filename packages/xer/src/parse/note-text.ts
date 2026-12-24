/** The HTML 4 names of U+00A0 to U+00FF in order, which is the set P6's notebook editor writes. */
const LATIN_1_NAMES =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 ' +
  'acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde ' +
  'Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute ' +
  'Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde ' +
  'auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ' +
  'ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';

const NAMED = new Map<string, string>([
  ['quot', '"'],
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['apos', "'"],
  ['ndash', '\u2013'],
  ['mdash', '\u2014'],
  ['lsquo', '\u2018'],
  ['rsquo', '\u2019'],
  ['ldquo', '\u201c'],
  ['rdquo', '\u201d'],
  ['bull', '\u2022'],
  ['hellip', '\u2026'],
  ['euro', '\u20ac'],
  ['trade', '\u2122'],
  ...LATIN_1_NAMES.split(' ').map((name, index): [string, string] => [name, String.fromCharCode(0xa0 + index)]),
]);

/** Elements whose content is not part of what the reader sees. */
const HIDDEN = /<(head|style|script|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
/** Tags that end a line where they start or end. */
const LINE_BREAK = /<\/?(?:br|p|div|li|tr|h[1-6]|ul|ol|table|blockquote|pre)\b[^>]*>/gi;
const TAG = /<[^>]*>/g;
const ENTITY = /&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g;

/**
 * A notebook value as P6 exports it has a DEL character in place of each character of a line
 * break; this puts the line breaks back.
 */
export function restoreLineBreaks(memo: string): string {
  return memo.includes('\x7f') ? memo.replaceAll('\x7f\x7f', '\n').replaceAll('\x7f', '\n') : memo;
}

/** Turns notebook HTML into the text a reader would see: one line per paragraph, list item or line break. */
export function htmlToText(html: string): string {
  const lines = html
    .replace(HIDDEN, ' ')
    .replace(COMMENT, ' ')
    // Line breaks in HTML source are only white space.
    .replace(/\s+/g, ' ')
    .replace(LINE_BREAK, '\n')
    .replace(TAG, '')
    .replace(ENTITY, decodeEntity)
    .split('\n');
  const text: string[] = [];
  for (const line of lines) {
    const trimmed = line.replace(/[ \u00a0]+/g, ' ').trim();
    if (trimmed !== '') text.push(trimmed);
  }
  return text.join('\n');
}

function decodeEntity(entity: string, body: string): string {
  if (body.charCodeAt(0) !== 0x23) return NAMED.get(body) ?? entity;
  const hex = body.charCodeAt(1) === 0x78 || body.charCodeAt(1) === 0x58;
  const code = hex ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
  return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : entity;
}

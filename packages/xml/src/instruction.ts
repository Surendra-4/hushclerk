import { isNameChar, isNameStart, isSpace } from './chars';
import { XmlSyntaxError } from './error';

const BYTE_ORDER_MARK = 0xfeff;

const S = '[ \\t\\r\\n]';
const pseudoAttribute = (name: string, value: string, quoteGroup: number): string =>
  `${S}+${name}${S}*=${S}*(["'])${value}\\${quoteGroup}`;

/**
 * XMLDecl of XML 1.0 §2.8: a version, then optionally an encoding, then optionally standalone.
 * A version of just "1." passes, as it does in libxml2, so that we refuse nothing it reads.
 */
const XML_DECLARATION = new RegExp(
  `^<\\?xml${pseudoAttribute('version', '1\\.[0-9]*', 1)}` +
    `(?:${pseudoAttribute('encoding', '[A-Za-z][A-Za-z0-9._-]*', 2)})?` +
    `(?:${pseudoAttribute('standalone', '(?:yes|no)', 3)})?${S}*\\?>$`,
);

/**
 * Offset just past the `?>` that ends the processing instruction starting at `start`.
 *
 * A target that spells "xml" in any case is reserved (§2.6): it has to be the XML declaration,
 * which has a fixed form and may only open the document.
 */
export function instructionEnd(src: string, start: number): number {
  const n = src.length;
  let i = start + 2;
  if (i < n && !isNameStart(src.charCodeAt(i))) {
    throw new XmlSyntaxError('Expected a processing instruction target', i);
  }
  while (i < n && isNameChar(src.charCodeAt(i))) i++;
  const close = src.indexOf('?>', i);
  if (close < 0) throw new XmlSyntaxError('Unterminated processing instruction', start);
  if (close > i && !isSpace(src.charCodeAt(i))) {
    throw new XmlSyntaxError('Expected white space after the processing instruction target', i);
  }
  if (i - start === 5 && src.slice(start + 2, i).toLowerCase() === 'xml') {
    if (start > (src.charCodeAt(0) === BYTE_ORDER_MARK ? 1 : 0)) {
      throw new XmlSyntaxError('The XML declaration must open the document', start);
    }
    if (!XML_DECLARATION.test(src.slice(start, close + 2))) {
      throw new XmlSyntaxError('Malformed XML declaration', start);
    }
  }
  return close + 2;
}

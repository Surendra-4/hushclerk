import type { CreateScanner, XmlAttr, XmlScanner, XmlTokenKind } from './api';
import { isNameChar, isNameStart, isSpace } from './chars';
import { doctypeEnd } from './doctype';
import { decodeAttribute, decodeCdata, decodeCharacterData } from './entities';
import { XmlSyntaxError } from './error';
import { instructionEnd } from './instruction';
import { NameTable } from './name-table';

const BANG = 33;
const QUOT = 34;
const APOS = 39;
const SLASH = 47;
const LT = 60;
const EQUALS = 61;
const GT = 62;
const QUESTION = 63;
const END_OF_INPUT = -1;

/**
 * Text between tags is mostly a few characters long. Up to this many are checked one by one,
 * which beats the call into indexOf; longer runs are handed to indexOf, which is faster per
 * character.
 */
const SHORT_TEXT = 16;

/**
 * The scanner behind createScanner. It keeps the name and the attribute offsets of the current
 * tag where the namespace scanner, which extends it, can reach them.
 */
export class Scanner implements XmlScanner {
  readonly src: string;
  kind: XmlTokenKind = 'text';
  start = 0;
  end = 0;
  name = '';

  /** On a tag, the id of `name` in `names`, or -1 for a name the table does not share. */
  protected nameId = -1;
  protected readonly names = new NameTable();
  /** Four offsets for each attribute of the current tag: name start, name end, value start, value end. */
  protected attrOffsets = new Int32Array(64);
  /** How many entries of `attrOffsets` the current tag uses. */
  protected attrFill = 0;

  constructor(src: string) {
    this.src = src;
  }

  next(): boolean {
    const src = this.src;
    const n = src.length;
    const at = this.end;
    if (at >= n) return false;
    this.start = at;
    this.attrFill = 0;

    if (src.charCodeAt(at) !== LT) {
      let i = at + 1;
      const near = i + SHORT_TEXT < n ? i + SHORT_TEXT : n;
      while (i < near && src.charCodeAt(i) !== LT) i++;
      if (i === near && near < n) {
        i = src.indexOf('<', near);
        if (i < 0) i = n;
      }
      this.kind = 'text';
      this.name = '';
      this.end = i;
      return true;
    }

    const c = at + 1 < n ? src.charCodeAt(at + 1) : END_OF_INPUT;
    if (c === SLASH) {
      this.endTag(at);
    } else if (c === BANG) {
      this.name = '';
      this.declaration(at);
    } else if (c === QUESTION) {
      this.name = '';
      this.end = instructionEnd(src, at);
      this.kind = 'pi';
    } else {
      this.startTag(at);
    }
    return true;
  }

  attr(name: string): string | undefined {
    const src = this.src;
    const offsets = this.attrOffsets;
    for (let a = 0; a < this.attrFill; a += 4) {
      const nameStart = offsets[a];
      if (offsets[a + 1] - nameStart === name.length && src.startsWith(name, nameStart)) {
        return decodeAttribute(src, offsets[a + 2], offsets[a + 3]);
      }
    }
    return undefined;
  }

  attrs(): XmlAttr[] {
    const src = this.src;
    const offsets = this.attrOffsets;
    const attrs: XmlAttr[] = [];
    for (let a = 0; a < this.attrFill; a += 4) {
      const start = offsets[a + 2];
      const end = offsets[a + 3];
      attrs.push({
        name: src.slice(offsets[a], offsets[a + 1]),
        value: decodeAttribute(src, start, end),
        start,
        end,
      });
    }
    return attrs;
  }

  text(): string {
    if (this.kind === 'text') return decodeCharacterData(this.src, this.start, this.end);
    if (this.kind === 'cdata') return decodeCdata(this.src, this.start + 9, this.end - 3);
    return '';
  }

  private startTag(at: number): void {
    const src = this.src;
    const n = src.length;
    let offsets = this.attrOffsets;
    let fill = 0;
    let i = this.readName(at + 1);
    for (;;) {
      let c = i < n ? src.charCodeAt(i) : END_OF_INPUT;
      if (c === GT) {
        this.kind = 'open';
        this.end = i + 1;
        break;
      }
      if (c === SLASH) {
        if (i + 1 >= n || src.charCodeAt(i + 1) !== GT) this.fail('Expected ">" after "/"', i + 1);
        this.kind = 'empty';
        this.end = i + 2;
        break;
      }
      if (!isSpace(c)) this.fail('Expected white space, ">" or "/>"', i);
      i++;
      while (i < n && isSpace(src.charCodeAt(i))) i++;
      if (i >= n) this.cutShort();
      c = src.charCodeAt(i);
      if (c === GT || c === SLASH) continue;

      if (!isNameStart(c)) this.fail('Expected an attribute name', i);
      const nameStart = i++;
      while (i < n && isNameChar(src.charCodeAt(i))) i++;
      const nameEnd = i;
      while (i < n && isSpace(src.charCodeAt(i))) i++;
      if (i >= n || src.charCodeAt(i) !== EQUALS) this.fail('Expected "=" after the attribute name', i);
      i++;
      while (i < n && isSpace(src.charCodeAt(i))) i++;
      const quote = i < n ? src.charCodeAt(i) : END_OF_INPUT;
      if (quote !== QUOT && quote !== APOS) this.fail('Expected a quoted attribute value', i);
      const valueStart = ++i;
      for (;;) {
        if (i >= n) this.cutShort();
        c = src.charCodeAt(i);
        if (c === quote) break;
        if (c === LT) this.fail('"<" is not allowed in an attribute value', i);
        i++;
      }

      if (fill === offsets.length) offsets = this.growAttrOffsets();
      offsets[fill] = nameStart;
      offsets[fill + 1] = nameEnd;
      offsets[fill + 2] = valueStart;
      offsets[fill + 3] = i;
      fill += 4;
      i++;
    }
    this.attrFill = fill;
  }

  private endTag(at: number): void {
    const src = this.src;
    const n = src.length;
    let i = this.readName(at + 2);
    while (i < n && isSpace(src.charCodeAt(i))) i++;
    if (i >= n || src.charCodeAt(i) !== GT) this.fail('Expected ">" to end the closing tag', i);
    this.kind = 'close';
    this.end = i + 1;
  }

  /** Reads the element name at `from` into `name` and `nameId`; returns the offset just past it. */
  private readName(from: number): number {
    const src = this.src;
    const n = src.length;
    if (from >= n) this.cutShort();
    let c = src.charCodeAt(from);
    if (!isNameStart(c)) this.fail('Expected an element name', from);
    // Kept to 30 bits so that every engine holds the hash as a small integer, never a boxed number.
    let hash = c;
    let i = from + 1;
    while (i < n) {
      c = src.charCodeAt(i);
      if (!isNameChar(c)) break;
      hash = (Math.imul(hash, 31) + c) & 0x3fffffff;
      i++;
    }
    const id = this.names.intern(src, from, i, hash);
    this.nameId = id;
    this.name = id < 0 ? src.slice(from, i) : this.names.names[id];
    return i;
  }

  /** Scans the comment, CDATA section or DOCTYPE that starts with the `<!` at `at`. */
  private declaration(at: number): void {
    const src = this.src;
    if (src.startsWith('--', at + 2)) {
      // "--" may not appear inside a comment (XML 1.0 §2.5), so the first one has to end it.
      const close = src.indexOf('--', at + 4);
      if (close < 0 || close + 2 >= src.length) throw new XmlSyntaxError('Unterminated comment', at);
      if (src.charCodeAt(close + 2) !== GT) {
        throw new XmlSyntaxError('"--" is not allowed inside a comment', close);
      }
      this.kind = 'comment';
      this.end = close + 3;
    } else if (src.startsWith('[CDATA[', at + 2)) {
      const close = src.indexOf(']]>', at + 9);
      if (close < 0) throw new XmlSyntaxError('Unterminated CDATA section', at);
      this.kind = 'cdata';
      this.end = close + 3;
    } else if (src.startsWith('DOCTYPE', at + 2)) {
      this.end = doctypeEnd(src, at);
      this.kind = 'doctype';
    } else {
      throw new XmlSyntaxError('Expected a comment, a CDATA section or a DOCTYPE after "<!"', at);
    }
  }

  private growAttrOffsets() {
    const grown = new Int32Array(this.attrOffsets.length * 2);
    grown.set(this.attrOffsets);
    this.attrOffsets = grown;
    return grown;
  }

  /** Reports a problem at `at` inside the tag being scanned. */
  private fail(message: string, at: number): never {
    if (at >= this.src.length) this.cutShort();
    throw new XmlSyntaxError(message, at);
  }

  /** Reports a tag that the end of input cuts short, at the offset where the tag starts. */
  private cutShort(): never {
    throw new XmlSyntaxError('Unterminated tag', this.start);
  }
}

/**
 * Creates a lossless pull scanner over `src`. It checks the syntax of every token but not how
 * tags nest, so it also reads fragments; createNsScanner and parseXml check nesting.
 *
 * It does not check that text holds only characters XML allows, what `&` refers to, the inside
 * of a DOCTYPE, or that a tag's attribute names differ (parseXml checks the last): none of that
 * changes where a token ends.
 *
 * `text()` and attribute values are what a parser would report: references resolved and line
 * ends normalised. Slice `src` for the raw characters.
 */
export const createScanner: CreateScanner = (src) => new Scanner(src);

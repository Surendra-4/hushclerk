import { indexOf, latin1Bytes } from './bytes';
import { isWhitespace, Lexer, type Token } from './lexer';
import { integerOf, lookup, NULL, type PdfDict, type PdfObject, type PdfRef } from './objects';
import { StructureError } from './structure-error';

const UNSIGNED_INTEGER = /^\d+$/;
const ENDSTREAM = latin1Bytes('endstream');
/** Keywords that can only follow an object, so they close whatever is still open. */
const AFTER_OBJECT = new Set(['endobj', 'stream', 'endstream']);
/** Deeper nesting than any real document has; a guard against exhausting the stack. */
const MAX_DEPTH = 200;

const isWord = (token: Token, text: string): boolean => token.type === 'word' && token.text === text;
const isUnsigned = (token: Token): token is Token & { type: 'word' } =>
  token.type === 'word' && UNSIGNED_INTEGER.test(token.text);

/** Reads objects from a token stream. Telling `12 0 R` from two numbers takes two tokens of lookahead. */
export class ObjectParser {
  private readonly ahead: Token[] = [];
  /** Offset just past the last token taken. */
  position: number;

  constructor(
    private readonly lexer: Lexer,
    start: number,
  ) {
    this.position = start;
  }

  peek(distance = 0): Token {
    while (this.ahead.length <= distance) this.ahead.push(this.lexer.next());
    return this.ahead[distance];
  }

  take(): Token {
    const token = this.peek();
    this.ahead.shift();
    this.position = token.end;
    return token;
  }

  /**
   * The next object, or undefined where none starts: at the end of the data, at a keyword that
   * ends the indirect object, or at a closing bracket (left in place for the container it closes).
   */
  parse(depth = 0): PdfObject | undefined {
    const token = this.peek();
    if (token.type === 'string') {
      this.take();
      return { kind: 'string', bytes: token.bytes };
    }
    if (token.type === '<<' || token.type === '[') {
      if (depth === MAX_DEPTH) throw new StructureError('objects are nested too deeply');
      this.take();
      const closer = token.type === '<<' ? '>>' : ']';
      const items: PdfObject[] = [];
      while (this.peek().type !== closer) {
        const item = this.parse(depth + 1);
        // Unterminated, or closed by the wrong bracket: end here and let the enclosing container see it.
        if (item === undefined) return { kind: token.type === '<<' ? 'dict' : 'array', items };
        items.push(item);
      }
      this.take();
      return { kind: token.type === '<<' ? 'dict' : 'array', items };
    }
    if (token.type !== 'word' || AFTER_OBJECT.has(token.text)) return undefined;
    this.take();
    if (isUnsigned(token)) {
      const generation = this.peek();
      if (isUnsigned(generation) && isWord(this.peek(1), 'R')) {
        this.take();
        this.take();
        return { kind: 'ref', number: Number(token.text), generation: Number(generation.text) };
      }
    }
    return { kind: 'raw', text: token.text };
  }
}

export interface IndirectObject {
  number: number;
  generation: number;
  value: PdfObject;
  /** For a stream, its bytes as stored: still compressed. */
  data?: Uint8Array;
  /** Offset just past the object. */
  end: number;
}

/** Resolves a stream's indirect /Length; undefined when the referenced object is not a known integer. */
export type LengthResolver = (reference: PdfRef) => number | undefined;

/**
 * Reads the indirect object whose `N G obj` header starts at `offset`; undefined when there is no
 * such header there. Tokens are not read past `limit`, though a stream's data may extend beyond it.
 */
export function readIndirectObject(
  bytes: Uint8Array,
  offset: number,
  limit: number,
  resolveLength: LengthResolver,
): IndirectObject | undefined {
  const parser = new ObjectParser(new Lexer(bytes, offset, limit), offset);
  const number = parser.take();
  const generation = parser.take();
  if (!isUnsigned(number) || !isUnsigned(generation) || !isWord(parser.take(), 'obj')) return undefined;

  const object: IndirectObject = {
    number: Number(number.text),
    generation: Number(generation.text),
    value: parser.parse() ?? NULL,
    end: parser.position,
  };
  let rest = parser;
  if (object.value.kind === 'dict' && isWord(parser.peek(), 'stream')) {
    const stream = readStreamData(bytes, parser.take().end, object.value, resolveLength);
    object.data = stream.data;
    object.end = stream.end;
    rest = new ObjectParser(new Lexer(bytes, stream.end, Math.max(limit, stream.end)), stream.end);
  }
  if (isWord(rest.peek(), 'endobj')) object.end = rest.take().end;
  return object;
}

function readStreamData(
  bytes: Uint8Array,
  afterKeyword: number,
  dictionary: PdfDict,
  resolveLength: LengthResolver,
): { data: Uint8Array; end: number } {
  let start = afterKeyword;
  // Blanks between the keyword and its end of line are not allowed, but some producers write them.
  while (bytes[start] === 0x20 || bytes[start] === 0x09) start++;
  if (bytes[start] !== 0x0d && bytes[start] !== 0x0a) start = afterKeyword;
  // The data starts after CR LF or LF. A lone CR is forbidden for being ambiguous, and still occurs.
  if (bytes[start] === 0x0d) start++;
  if (bytes[start] === 0x0a) start++;

  const length = lookup(dictionary, 'Length');
  const declared = length?.kind === 'ref' ? resolveLength(length) : integerOf(length);
  if (declared !== undefined) {
    let keyword = start + declared;
    while (keyword < bytes.length && isWhitespace(bytes[keyword])) keyword++;
    if (indexOf(bytes, ENDSTREAM, keyword, keyword + ENDSTREAM.length) === keyword) {
      return { data: bytes.subarray(start, start + declared), end: keyword + ENDSTREAM.length };
    }
  }

  // /Length is missing or wrong: the data then runs up to the keyword. That takes in the end of
  // line before it, as qpdf does: a spare byte after the data harms no decoder, a missing one might.
  const keyword = indexOf(bytes, ENDSTREAM, start);
  if (keyword === -1) throw new StructureError('a stream has no endstream');
  return { data: bytes.subarray(start, keyword), end: keyword + ENDSTREAM.length };
}

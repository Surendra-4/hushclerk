/**
 * Contract for @odt/xml: a lossless XML scanner and the few helpers the tools share.
 * No DOM anywhere, so it runs in Web Workers and in Node.
 */

export type XmlTokenKind =
  | 'open'
  | 'close'
  | 'empty'
  | 'text'
  | 'cdata'
  | 'comment'
  | 'pi'
  | 'doctype';

export interface XmlAttr {
  /** Qualified name as written, e.g. "w:val" or "xmlns:w". */
  name: string;
  /** Decoded value. */
  value: string;
  /** Half-open source range of the raw value, without its quotes. */
  start: number;
  end: number;
}

/**
 * Pull scanner over an XML string. Tokens are half-open ranges [start, end) of `src` that tile it
 * exactly: joining every token's slice reproduces the input character for character. The scanner
 * object is reused for every token, so copy the fields you need before calling next().
 */
export interface XmlScanner {
  readonly src: string;
  kind: XmlTokenKind;
  start: number;
  end: number;
  /** Qualified name for open, close and empty tokens; '' for the rest. */
  name: string;
  /** Advance to the next token. False at the end of input. Throws XmlSyntaxError on malformed markup. */
  next(): boolean;
  /** Decoded value of one attribute of the current open or empty tag, by qualified name. */
  attr(name: string): string | undefined;
  /** All attributes of the current open or empty tag, in source order. */
  attrs(): XmlAttr[];
  /** Decoded character data of the current text or cdata token, with line ends as a parser reports them (CR LF and CR become LF). */
  text(): string;
}

/**
 * A scanner that also resolves namespaces, so callers match elements by namespace URI and local
 * name instead of trusting the prefix a producer happened to choose.
 */
export interface NsScanner extends XmlScanner {
  /** Namespace URI of the current open, close or empty tag ('' when unbound). */
  ns: string;
  /** Local name of the current open, close or empty tag. */
  local: string;
  /** Nesting depth of the current tag: 1 for the root element. On any other token, the depth of the element it sits in. */
  depth: number;
  /** Decoded value of an attribute by namespace URI ('' for unprefixed attributes) and local name. */
  attrNs(ns: string, local: string): string | undefined;
}

export type CreateScanner = (src: string) => XmlScanner;
export type CreateNsScanner = (src: string) => NsScanner;

/** A parsed element, for small documents where a tree is more convenient than a scanner. */
export interface XmlNode {
  /** Qualified name as written. */
  name: string;
  local: string;
  ns: string;
  /** Attributes by qualified name, decoded. */
  attrs: Record<string, string>;
  children: XmlNode[];
  /** Character data directly inside this element, decoded and concatenated. */
  text: string;
}

export type ParseXml = (src: string) => XmlNode;

export type XmlEncoding = 'utf-8' | 'utf-16le' | 'utf-16be';

export interface DecodedXml {
  text: string;
  encoding: XmlEncoding;
  /** Whether the bytes started with a byte-order mark. */
  bom: boolean;
}

/** Decodes an XML part by its byte-order mark or declaration. */
export type DecodeXml = (bytes: Uint8Array) => DecodedXml;
/** Encodes text back the way `decodeXml` found it, so an edited part keeps its encoding. */
export type EncodeXml = (text: string, like: Pick<DecodedXml, 'encoding' | 'bom'>) => Uint8Array;

/** Resolves the five predefined entities and numeric character references; anything else is left as written. */
export type DecodeEntities = (raw: string) => string;
/** Escapes text for element content. Drops characters XML 1.0 cannot carry. */
export type EscapeText = (text: string) => string;
/** Escapes text for a double-quoted attribute value. */
export type EscapeAttr = (text: string) => string;

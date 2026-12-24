import type { XmlNode, XmlTokenKind } from '../../src/index';

/**
 * Generates random well-formed XML together with a record of what a scanner must report for it.
 * The record comes from the generator's own bookkeeping (it knows which namespaces it declared
 * and what every escape stands for), not from scanning the output.
 */

const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

export interface ExpectedAttr {
  name: string;
  ns: string;
  local: string;
  /** The value as written, between its quotes. */
  raw: string;
  value: string;
}

export interface ExpectedToken {
  kind: XmlTokenKind;
  raw: string;
  /** '' except on tags. */
  name: string;
  ns: string;
  local: string;
  /** For a tag, its element's depth; for anything else, the depth of the enclosing element. */
  depth: number;
  attrs: ExpectedAttr[];
  /** Decoded text of a text or cdata token. */
  text: string;
}

export interface RandomDocument {
  src: string;
  tokens: ExpectedToken[];
}

interface Piece {
  raw: string;
  value: string;
}

function literal(text: string): Piece {
  return { raw: text, value: text };
}

const PREDEFINED: Piece[] = [
  { raw: '&lt;', value: '<' },
  { raw: '&gt;', value: '>' },
  { raw: '&amp;', value: '&' },
  { raw: '&quot;', value: '"' },
  { raw: '&apos;', value: "'" },
];

const LITERALS = [
  'a', 'Z', '0', ' ', '  ', '>', '"', "'", ']', ']]', '-', '--', '=', '/', '?', '!', ';', '#', 'x',
  'word', 'two words', 'xmlns', 'amp;', 'lt;', 'é', 'ß', '日本語', '😀', '\u00a0', '\u2028', '\ufeff',
  '\ufffd',
];

// A carriage return is only safe to generate with what follows it: CR LF is one line end, and a
// lone CR must not be followed by a piece that starts with LF.
const TEXT_LINE_ENDS: Piece[] = [
  { raw: '\n', value: '\n' },
  { raw: '\t', value: '\t' },
  { raw: '\r\n', value: '\n' },
  { raw: '\rx', value: '\nx' },
];

const VALUE_WHITE_SPACE: Piece[] = [
  { raw: '\n', value: ' ' },
  { raw: '\t', value: ' ' },
  { raw: '\r\n', value: ' ' },
  { raw: '\rx', value: ' x' },
];

/**
 * Not well-formed, or not resolvable without a DTD: a conforming parser rejects these, the
 * scanner leaves them as written. Each ends so that the next piece cannot complete a reference.
 */
const LEFT_AS_WRITTEN = [
  '& ', '&;', '&unknown;', '&#;', '&#x;', '&#xZZ;', '&#1114112;', '&#x110000;', '&#X41;', '&lt ',
  '&amp ', '&#65 ', '&#x41 ', '&apos ;', '\ud800', '\udc00',
];

const VALID_CODE_POINTS = [
  9, 10, 13, 32, 34, 38, 39, 60, 62, 65, 0xa0, 0xe9, 0x2019, 0x65e5, 0xd7ff, 0xe000, 0xfffd,
  0x10000, 0x1f600, 0x10ffff,
];
const INVALID_CODE_POINTS = [0, 1, 8, 0xb, 0x1f, 0xd800, 0xdfff, 0xfffe, 0xffff];

const LOCALS = [
  'a', 'b', 'p', 'r', 't', 'rPr', 'tbl', 'c', 'v', 'row', 'sheetData', 'item-1', 'x.y', '_u', 'A1',
  'données', '名前', 'graphicData', 'AlternateContent', 'aVeryLongElementNameWellPastThirteenCharacters',
];
const PREFIXES = ['w', 'a', 'r', 'mc', 'x', 'ns1', 'p-q', 'v.1', '_', 'xm'];
const URIS = [
  'urn:a', 'urn:b', 'urn:c',
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://schemas.openxmlformats.org/drawingml/2006/main',
  'http://example.com/q?a=1&b=2',
];
/** Namespace names a strict parser turns away for not being URIs; to the scanner they are just strings. */
const LOOSE_URIS = ['urn:ü', 'not a uri', '#'];
const ATTRIBUTE_LOCALS = [
  'val', 'id', 'type', 'w', 'x', 'r', 'Target', 'xmlnsfoo', 'xm', 'long-attribute.name_1', 'ö',
];

const COMMENT_PIECES = ['a', ' ', '-', '<', '>', '&', '"', "'", ']]>', '?>', '<!', 'x-y', '\n', 'é', '😀', '<b>', '&amp;'];
const INSTRUCTION_TARGETS = ['p', 'pi', 'mso-application', 'xml-stylesheet', 'target.1', '_t'];
const INSTRUCTION_PIECES = ['a', ' ', '?', '>', '<', '&', '"', "'", 'x="1"', '?x', '\n', 'é'];
const CDATA_PIECES: Piece[] = [
  ...['a', ' ', '<', '>', '&', ']', ']]', ']>', '&lt;', '<b>', '</b>', '\n', 'é', '😀'].map(literal),
  { raw: '\r\n', value: '\n' },
  { raw: '\rx', value: '\nx' },
];
const SUBSET_PIECES = [
  `<!ENTITY e1 "]>'">`,
  `<!ENTITY e2 ']>"'>`,
  `<!-- ]> " ' -->`,
  `<?p ]> ' ?>`,
  '<!ELEMENT doc ANY>',
  '<!ATTLIST doc zzz CDATA #IMPLIED>',
  '<!NOTATION n SYSTEM "n>">',
];
const EXTERNAL_IDS = ['', ' SYSTEM "a>b.dtd"', ` SYSTEM 'a"b>c'`, ' PUBLIC "-//X//DTD Y//EN" "y>z.dtd"'];
const GAPS = [' ', ' ', ' ', '  ', '\n', '\t', '\r\n', '\n  '];

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Escapes a value for writing between double quotes. */
function escapeValue(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
}

class Generator {
  private readonly random: () => number;
  private readonly strict: boolean;
  private readonly tokens: ExpectedToken[] = [];
  /** Namespace bindings in scope, one map per open element; '' is the default namespace. */
  private readonly scopes: Map<string, string>[] = [new Map([['xml', XML_NS]])];
  private budget: number;

  constructor(seed: number, strict: boolean) {
    this.random = mulberry32(seed);
    this.strict = strict;
    this.budget = 3 + this.int(this.chance(0.1) ? 600 : 50);
  }

  document(): RandomDocument {
    if (!this.strict && this.chance(0.15)) this.text(literal('\uFEFF'), 0);
    if (this.chance(0.6)) this.token('pi', this.xmlDeclaration(), 0);
    this.misc();
    if (this.chance(0.25)) {
      this.token('doctype', this.doctype(), 0);
      this.misc();
    }
    this.element(1);
    this.misc();
    return { src: this.tokens.map((token) => token.raw).join(''), tokens: this.tokens };
  }

  private int(below: number): number {
    return Math.floor(this.random() * below);
  }

  private chance(probability: number): boolean {
    return this.random() < probability;
  }

  private pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)];
  }

  private join(count: number, make: () => Piece): Piece {
    const piece = { raw: '', value: '' };
    for (let i = 0; i < count; i++) {
      const next = make();
      piece.raw += next.raw;
      piece.value += next.value;
    }
    return piece;
  }

  private gap(required: boolean): string {
    return required || this.chance(0.15) ? this.pick(GAPS) : '';
  }

  private token(kind: XmlTokenKind, raw: string, depth: number): ExpectedToken {
    const token = { kind, raw, name: '', ns: '', local: '', depth, attrs: [], text: '' };
    this.tokens.push(token);
    return token;
  }

  /** Adds character data. Two runs of text with no markup between them are one token. */
  private text(piece: Piece, depth: number): void {
    const last = this.tokens.at(-1);
    if (last?.kind === 'text') {
      last.raw += piece.raw;
      last.text += piece.value;
    } else {
      this.token('text', piece.raw, depth).text = piece.value;
    }
  }

  /** What may stand outside the root element: white space, comments, processing instructions. */
  private misc(): void {
    for (let count = this.int(4); count > 0; count--) {
      const roll = this.random();
      if (roll < 0.5) this.text(this.pick([literal(' '), literal('\n'), literal('\n  '), { raw: '\r\n', value: '\n' }]), 0);
      else if (roll < 0.8) this.token('comment', this.comment(), 0);
      else this.token('pi', this.instruction(), 0);
    }
  }

  private xmlDeclaration(): string {
    const quote = this.pick(['"', "'"]);
    let raw = `<?xml version=${quote}1.0${quote}`;
    if (this.chance(0.7)) raw += ` encoding=${quote}UTF-8${quote}`;
    if (this.chance(0.5)) raw += ` standalone=${quote}yes${quote}`;
    return `${raw}${this.gap(false)}?>`;
  }

  private doctype(): string {
    let subset = '';
    if (this.chance(0.7)) {
      const pieces = SUBSET_PIECES.filter(() => this.chance(0.4));
      subset = ` [${pieces.map((piece) => this.gap(false) + piece).join('')}${this.gap(false)}]`;
    }
    return `<!DOCTYPE doc${this.pick(EXTERNAL_IDS)}${subset}${this.gap(false)}>`;
  }

  private comment(): string {
    for (;;) {
      const body = this.join(this.int(6), () => literal(this.pick(COMMENT_PIECES))).raw;
      if (!body.includes('--') && !body.endsWith('-')) return `<!--${body}-->`;
    }
  }

  private instruction(): string {
    for (;;) {
      const data = this.join(this.int(5), () => literal(this.pick(INSTRUCTION_PIECES))).raw;
      if (!data.includes('?>')) {
        return `<?${this.pick(INSTRUCTION_TARGETS)}${data === '' ? '' : this.gap(true) + data}?>`;
      }
    }
  }

  private cdata(depth: number): void {
    for (;;) {
      const body = this.join(this.int(6), () => this.pick(CDATA_PIECES));
      if (!body.raw.includes(']]>')) {
        this.token('cdata', `<![CDATA[${body.raw}]]>`, depth).text = body.value;
        return;
      }
    }
  }

  private characterReference(): Piece {
    const code =
      !this.strict && this.chance(0.15) ? this.pick(INVALID_CODE_POINTS) : this.pick(VALID_CODE_POINTS);
    const hex = this.chance(0.5);
    let digits = hex ? code.toString(16) : String(code);
    if (this.chance(0.5)) digits = digits.toUpperCase();
    if (this.chance(0.2)) digits = '0'.repeat(1 + this.int(3)) + digits;
    return { raw: `&#${hex ? 'x' : ''}${digits};`, value: String.fromCodePoint(code) };
  }

  private characterData(): Piece {
    for (;;) {
      const piece = this.join(1 + this.int(6), () => {
        const roll = this.random();
        if (roll < 0.5) return literal(this.pick(LITERALS));
        if (roll < 0.65) return this.pick(PREDEFINED);
        if (roll < 0.8) return this.characterReference();
        if (roll < 0.92 || this.strict) return this.pick(TEXT_LINE_ENDS);
        return literal(this.pick([...LEFT_AS_WRITTEN, ']]>']));
      });
      // "]]>" in character data is an error to a conforming parser; the scanner takes it as text.
      if (!this.strict || !piece.raw.includes(']]>')) return piece;
    }
  }

  private attributeValue(): Piece {
    return this.join(this.int(5), () => {
      const roll = this.random();
      if (roll < 0.5) {
        const text = this.pick(LITERALS);
        return { raw: escapeValue(text), value: text };
      }
      if (roll < 0.65) return this.pick(PREDEFINED);
      if (roll < 0.8) return this.characterReference();
      if (roll < 0.92 || this.strict) return this.pick(VALUE_WHITE_SPACE);
      return literal(this.pick(LEFT_AS_WRITTEN));
    });
  }

  private element(depth: number): void {
    this.budget--;
    const scope = new Map(this.scopes[this.scopes.length - 1]);
    const attrs: ExpectedAttr[] = [];

    const declarations = depth === 1 ? this.int(5) : this.chance(0.3) ? 1 + this.int(3) : 0;
    for (let i = 0; i < declarations; i++) {
      const prefix = this.chance(0.25) ? '' : this.pick(PREFIXES);
      const name = prefix === '' ? 'xmlns' : `xmlns:${prefix}`;
      if (attrs.some((attr) => attr.name === name)) continue;
      let uri = this.pick(!this.strict && this.chance(0.1) ? LOOSE_URIS : URIS);
      // xmlns="" takes the default namespace away. xmlns:p="" is only legal in Namespaces 1.1;
      // the scanner treats the prefix as unbound from there on.
      if (prefix === '' ? this.chance(0.25) : !this.strict && this.chance(0.05)) uri = '';
      scope.set(prefix, uri);
      attrs.push({
        name,
        ns: prefix === '' ? '' : XMLNS_NS,
        local: prefix === '' ? 'xmlns' : prefix,
        raw: escapeValue(uri),
        value: uri,
      });
    }

    const bound = [...scope.keys()].filter((prefix) => prefix !== '' && prefix !== 'xml');
    let prefix = bound.length > 0 && this.chance(0.6) ? this.pick(bound) : '';
    // A prefix nobody declared is a namespace error to a parser; the scanner reports namespace ''.
    if (!this.strict && this.chance(0.03)) prefix = 'undeclared';
    const local = this.pick(LOCALS);
    const name = prefix === '' ? local : `${prefix}:${local}`;
    const ns = scope.get(prefix) ?? '';

    const expanded = new Set<string>();
    const plain = this.pick([0, 0, 0, 1, 1, 2, 3, 5, this.chance(0.05) ? 70 : 1]);
    for (let i = 0; i < plain; i++) {
      const attrPrefix = this.chance(0.3) ? this.pick([...bound, 'xml']) : '';
      const attrLocal =
        attrPrefix === 'xml' ? this.pick(['space', 'lang']) : i < 12 ? this.pick(ATTRIBUTE_LOCALS) : `n${i}`;
      const attrName = attrPrefix === '' ? attrLocal : `${attrPrefix}:${attrLocal}`;
      const attrNs = attrPrefix === '' ? '' : (scope.get(attrPrefix) ?? '');
      // Two attributes may not share a qualified name, nor a namespace and local name.
      if (attrs.some((attr) => attr.name === attrName) || expanded.has(`${attrNs}|${attrLocal}`)) continue;
      expanded.add(`${attrNs}|${attrLocal}`);
      const value = this.attributeValue();
      attrs.push({ name: attrName, ns: attrNs, local: attrLocal, raw: value.raw, value: value.value });
    }

    // Declarations may come after the attributes and the element name that rely on them.
    for (let i = attrs.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [attrs[i], attrs[j]] = [attrs[j], attrs[i]];
    }

    let raw = `<${name}`;
    for (const attr of attrs) {
      // Values are generated for double quotes. One without an apostrophe can sit between
      // apostrophes instead, and may then show its double quotes unescaped.
      let quote = '"';
      if (!attr.raw.includes("'") && this.chance(0.3)) {
        quote = "'";
        if (this.chance(0.5)) attr.raw = attr.raw.replaceAll('&quot;', '"');
      }
      raw += `${this.gap(true)}${attr.name}${this.gap(false)}=${this.gap(false)}${quote}${attr.raw}${quote}`;
    }
    raw += this.gap(false);

    const empty = this.chance(0.3);
    const open = this.token(empty ? 'empty' : 'open', `${raw}${empty ? '/>' : '>'}`, depth);
    Object.assign(open, { name, ns, local, attrs });
    if (empty) return;

    this.scopes.push(scope);
    let children = this.int(2);
    if (this.budget > 0) children = this.int(depth < 3 ? 8 : 5) + (this.budget > 80 ? 5 : 0);
    for (let i = 0; i < children; i++) {
      const roll = this.random();
      if (roll < 0.45 && this.budget > 0 && depth < 60) this.element(depth + 1);
      else if (roll < 0.75) {
        if (this.tokens.at(-1)?.kind !== 'text') this.text(this.characterData(), depth);
      } else if (roll < 0.85) this.token('comment', this.comment(), depth);
      else if (roll < 0.93) this.cdata(depth);
      else this.token('pi', this.instruction(), depth);
    }
    this.scopes.pop();
    Object.assign(this.token('close', `</${name}${this.gap(false)}>`, depth), { name, ns, local });
  }
}

/**
 * A random well-formed document and the tokens a scanner must report for it. With `strict`, only
 * constructs a conforming parser accepts and reports the same way, for comparison with one.
 */
export function randomDocument(seed: number, strict = false): RandomDocument {
  return new Generator(seed, strict).document();
}

/** The tree parseXml must build for a recorded token stream. */
export function expectedTree(tokens: ExpectedToken[]): XmlNode {
  const open: XmlNode[] = [];
  let root: XmlNode | undefined;
  for (const token of tokens) {
    const parent = open.at(-1);
    if (token.kind === 'open' || token.kind === 'empty') {
      const node: XmlNode = {
        name: token.name,
        local: token.local,
        ns: token.ns,
        attrs: Object.fromEntries(token.attrs.map((attr) => [attr.name, attr.value])),
        children: [],
        text: '',
      };
      if (parent === undefined) root = node;
      else parent.children.push(node);
      if (token.kind === 'open') open.push(node);
    } else if (token.kind === 'close') {
      open.pop();
    } else if (parent !== undefined && (token.kind === 'text' || token.kind === 'cdata')) {
      parent.text += token.text;
    }
  }
  if (root === undefined) throw new Error('the generator produced no root element');
  return root;
}

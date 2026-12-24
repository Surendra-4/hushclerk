import { decodeHtmlEntities } from './html-entities';

/** One line of a message body, with the structure it had in the message. */
export interface BodyLine {
  /** '' for a blank line. */
  text: string;
  /** How many quoted replies the line sits inside. */
  quote: number;
  /** How many list levels the line is indented by. */
  list: number;
  /** The bullet or number in front of a list item's first line; '' elsewhere. */
  marker: string;
}

function names(list: string): Set<string> {
  return new Set(list.split(' '));
}

const VOID = names('area base br col embed hr img input link meta param source track wbr');

/** Elements whose content is text for the browser, not markup: everything up to the end tag belongs to them. */
const RAW_TEXT = names('script style title textarea xmp iframe noembed noframes');
/** Elements that hold no message text; skipped whole when they are closed properly. */
const SKIPPED = new Set([...RAW_TEXT, ...names('head svg math object applet canvas audio video select template')]);

const TABLE_PARTS = names('table caption thead tbody tfoot tr td th');
const BLOCKS = new Set([
  ...TABLE_PARTS,
  ...names('address article aside blockquote body center dd details dir div dl dt fieldset figcaption figure footer'),
  ...names('form h1 h2 h3 h4 h5 h6 header html li main menu nav ol p pre section summary ul'),
]);
/** Blocks that browsers set apart with a blank line's worth of margin. */
const SPACED = names('blockquote dl h1 h2 h3 h4 h5 h6 p pre');
/** Start tags that end an open paragraph (HTML standard, "in body" insertion mode): every block but these. */
const INSIDE_PARAGRAPH = names('body html caption thead tbody tfoot tr td th');
const ENDS_PARAGRAPH = new Set([...BLOCKS, 'hr'].filter((name) => !INSIDE_PARAGRAPH.has(name)));

/** An end tag, or a start tag that implies one, never reaches past these to close an element outside them. */
const CELL_SCOPE = names('table td th caption');
const LIST_SCOPE = new Set(['ol', 'ul', ...CELL_SCOPE]);
const DEFINITION_SCOPE = new Set(['dl', ...CELL_SCOPE]);
const ROW_SCOPE = names('table tr');
const TABLE_SCOPE = names('table');

const HIDDEN_STYLE = /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i;
/** Word and Outlook write every line as a paragraph without margins, and say so in the class or the style. */
const TIGHT_CLASS = /(?:^|\s)Mso/;
const TIGHT_STYLE = /margin(?:-top|-bottom)?\s*:\s*0(?![\d.])/i;
/** Word writes a list item's bullet or number as text inside a span marked like this. */
const WORD_LIST_MARKER = /mso-list\s*:\s*Ignore/i;
/** Link targets that are code or point inside the message: showing them tells a reader nothing. */
const UNSHOWN_TARGET = /^(?:javascript|vbscript|data|cid|about|blob):/i;
const HTML_SPACES = /[ \t\n\r\f]+/g;
const BULLET = '\u2022';
const RULE = '\u2014'.repeat(16);
/** Browsers stop nesting elements at about this depth too. */
const MAX_DEPTH = 512;

interface Frame {
  name: string;
  block: boolean;
  spaced: boolean;
  hidden: boolean;
  quote: boolean;
  pre: boolean;
  indent: boolean;
  /** For ol and ul: the number of the next item, or null for bullets. */
  list?: { next: number | null };
  item?: true;
  link?: { href: string; text: string };
  wordMarker?: { text: string };
  row?: { cells: BodyLine[][] };
  /** For td and th: the lines collected outside the cell, to return to. */
  outer?: Lines;
}

/** Collected lines, and whether a paragraph gap is due before the next one. */
interface Lines {
  list: BodyLine[];
  gapDue: boolean;
}

function isBlank(line: BodyLine): boolean {
  return line.text === '';
}

function trimBlankEnds(lines: BodyLine[]): BodyLine[] {
  let start = 0;
  let end = lines.length;
  while (start < end && isBlank(lines[start])) start++;
  while (end > start && isBlank(lines[end - 1])) end--;
  return lines.slice(start, end);
}

/** What to show for a link target; '' when it is not worth showing. */
function linkTarget(href: string): string {
  const target = decodeHtmlEntities(href).replace(/\s+/g, '');
  if (target === '' || target.startsWith('#') || UNSHOWN_TARGET.test(target)) return '';
  const contact = /^(?:mailto|tel):([^?]*)/i.exec(target);
  if (contact === null) return target;
  try {
    return decodeURIComponent(contact[1]);
  } catch {
    return contact[1];
  }
}

/** Whether a link's text already is its address, give or take the scheme and a trailing slash. */
function showsTarget(label: string, target: string): boolean {
  const plain = (text: string): string =>
    text.toLowerCase().replace(/^[a-z][a-z0-9+.-]*:(?:\/\/)?/, '').replace(/^www\./, '').replace(/\/+$/, '');
  return plain(label) === plain(target);
}

class Converter {
  private lines: Lines = { list: [], gapDue: false };
  private readonly frames: Frame[] = [];
  private current = '';
  /** The current line exists: it has text, a hard space or a line break of its own. */
  private open = false;
  private marker: string | null = null;
  private quoteDepth = 0;
  private listDepth = 0;
  private hiddenDepth = 0;
  private preDepth = 0;
  private link: { href: string; text: string } | null = null;
  private wordMarker: { text: string } | null = null;
  private atPreStart = false;
  /** Names of skipped elements that turned out to have no end tag in the rest of the document. */
  private readonly unclosed = new Set<string>();

  convert(html: string): BodyLine[] {
    this.scan(html);
    while (this.frames.length > 0) this.leave();
    this.endLine(false);
    const lines: BodyLine[] = [];
    for (const line of trimBlankEnds(this.lines.list)) {
      if (!(isBlank(line) && lines.length > 0 && isBlank(lines[lines.length - 1]))) lines.push(line);
    }
    return lines;
  }

  private scan(html: string): void {
    const length = html.length;
    let at = 0;
    while (at < length) {
      const tag = html.indexOf('<', at);
      if (tag < 0) {
        this.text(html.slice(at));
        return;
      }
      if (tag > at) this.text(html.slice(at, tag));
      const next = html[tag + 1] ?? '';
      if (/[a-zA-Z]/.test(next)) {
        at = this.startTag(html, tag);
      } else if (next === '/') {
        const end = html.indexOf('>', tag + 2);
        const stop = end < 0 ? length : end;
        const name = html.slice(tag + 2, stop).trim().split(/[\s/]/, 1)[0].toLowerCase();
        if (name !== '') this.endTag(name);
        at = stop + 1;
      } else if (html.startsWith('<!--', tag)) {
        const end = html.indexOf('-->', tag + 4);
        at = end < 0 ? length : end + 3;
      } else if (next === '!' || next === '?') {
        // A doctype, a processing instruction, or one of Word's "<![if ...]>" marks: no text in any of them.
        const end = html.indexOf('>', tag + 2);
        at = end < 0 ? length : end + 1;
      } else {
        this.text('<');
        at = tag + 1;
      }
    }
  }

  /** Reads the start tag at `tag` and returns where scanning goes on. */
  private startTag(html: string, tag: number): number {
    const length = html.length;
    let at = tag + 1;
    while (at < length && !/[\s/>]/.test(html[at])) at++;
    const name = html.slice(tag + 1, at).toLowerCase();
    const attributes = new Map<string, string>();
    let selfClosing = false;
    while (at < length) {
      const char = html[at];
      if (char === '>') {
        at++;
        break;
      }
      if (char === '/' || /\s/.test(char)) {
        selfClosing = char === '/' && html[at + 1] === '>';
        at++;
        continue;
      }
      const nameStart = at;
      at++;
      while (at < length && !/[\s=/>]/.test(html[at])) at++;
      const attribute = html.slice(nameStart, at).toLowerCase();
      while (at < length && /\s/.test(html[at])) at++;
      let value = '';
      if (html[at] === '=') {
        at++;
        while (at < length && /\s/.test(html[at])) at++;
        const quote = html[at];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, at + 1);
          const stop = end < 0 ? length : end;
          value = html.slice(at + 1, stop);
          at = stop + 1;
        } else {
          const valueStart = at;
          while (at < length && !/[\s>]/.test(html[at])) at++;
          value = html.slice(valueStart, at);
        }
      }
      if (!attributes.has(attribute)) attributes.set(attribute, value);
    }

    if (SKIPPED.has(name)) {
      // Once no end tag was found for a name there is none further on either, and looking again
      // for every such start tag would take time quadratic in the size of the message.
      if (!this.unclosed.has(name)) {
        const closing = new RegExp(`</${name}(?=[\\s/>])`, 'gi');
        closing.lastIndex = at;
        const found = closing.exec(html);
        if (found !== null) {
          const end = html.indexOf('>', found.index);
          return end < 0 ? length : end + 1;
        }
        this.unclosed.add(name);
      }
      // Unclosed raw text runs to the end of the document, as in a browser; any other unclosed element is looked into.
      return RAW_TEXT.has(name) ? length : at;
    }
    this.startElement(name, attributes, selfClosing);
    return at;
  }

  private startElement(name: string, attributes: Map<string, string>, selfClosing: boolean): void {
    if (name === 'br') {
      this.endLine(true);
    } else if (name === 'hr') {
      this.closeInScope('p', CELL_SCOPE);
      this.endLine(false);
      this.text(RULE);
      this.endLine(false);
    } else if (name === 'img') {
      // An image is dropped; inside a link its description serves as the link's text.
      if (this.link !== null) this.text(attributes.get('alt') ?? '');
    } else if (!VOID.has(name) && !(selfClosing && name.includes(':'))) {
      this.enter(name, attributes);
    }
  }

  private endTag(name: string): void {
    if (name === 'br') {
      this.endLine(true);
      return;
    }
    const scope = TABLE_PARTS.has(name) ? null : CELL_SCOPE;
    if (!this.closeInScope(name, scope) && name === 'p') {
      // A stray </p> acts as an empty paragraph.
      this.endLine(false);
      this.lines.gapDue = true;
    }
  }

  /** Closes the nearest open `name` and everything inside it, unless one of `scope` is met first. */
  private closeInScope(name: string, scope: ReadonlySet<string> | null): boolean {
    for (let i = this.frames.length - 1; i >= 0; i--) {
      if (this.frames[i].name === name) {
        while (this.frames.length > i) this.leave();
        return true;
      }
      if (scope !== null && scope.has(this.frames[i].name)) return false;
    }
    return false;
  }

  private isOpenInScope(name: string, scope: ReadonlySet<string>): boolean {
    for (let i = this.frames.length - 1; i >= 0; i--) {
      if (this.frames[i].name === name) return true;
      if (scope.has(this.frames[i].name)) return false;
    }
    return false;
  }

  private enter(name: string, attributes: Map<string, string>): void {
    // End tags that HTML lets authors leave out.
    if (ENDS_PARAGRAPH.has(name)) this.closeInScope('p', CELL_SCOPE);
    if (name === 'li') this.closeInScope('li', LIST_SCOPE);
    if (name === 'dd' || name === 'dt') {
      this.closeInScope('dd', DEFINITION_SCOPE);
      this.closeInScope('dt', DEFINITION_SCOPE);
    }
    if (name === 'a') this.closeInScope('a', CELL_SCOPE);
    if (name === 'td' || name === 'th') {
      this.closeInScope('td', ROW_SCOPE);
      this.closeInScope('th', ROW_SCOPE);
      if (!this.isOpenInScope('tr', TABLE_SCOPE)) this.enter('tr', new Map());
    }
    if (name === 'tr' || name === 'tbody' || name === 'thead' || name === 'tfoot') this.closeInScope('tr', TABLE_SCOPE);
    // Deeper elements are read as if their tags were not there, which bounds the work an end tag can cause.
    if (this.frames.length >= MAX_DEPTH) return;

    const style = attributes.get('style') ?? '';
    const tight = TIGHT_CLASS.test(attributes.get('class') ?? '') || TIGHT_STYLE.test(style);
    const isList = name === 'ol' || name === 'ul';
    const frame: Frame = {
      name,
      block: BLOCKS.has(name),
      // Only the outermost list stands apart; one nested in an item follows the item's text directly.
      spaced: (SPACED.has(name) && !(name === 'p' && tight)) || (isList && this.listDepth === 0),
      hidden: attributes.has('hidden') || HIDDEN_STYLE.test(style),
      quote: name === 'blockquote',
      pre: name === 'pre',
      indent: isList || name === 'dd',
    };
    if (frame.block) this.endLine(false);
    if (frame.spaced) this.lines.gapDue = true;

    if (name === 'ol') frame.list = { next: Number.parseInt(attributes.get('start') ?? '1', 10) || 1 };
    if (name === 'ul') frame.list = { next: null };
    if (name === 'li') {
      frame.item = true;
      const list = this.frames.findLast((open) => open.list !== undefined)?.list;
      const value = Number.parseInt(attributes.get('value') ?? '', 10);
      if (list === undefined || list.next === null) {
        this.marker = BULLET;
      } else {
        if (!Number.isNaN(value)) list.next = value;
        this.marker = `${list.next}.`;
        list.next++;
      }
    }
    if (name === 'a' && attributes.has('href') && this.hiddenDepth === 0) {
      frame.link = { href: attributes.get('href') ?? '', text: '' };
      this.link = frame.link;
    }
    if (name === 'span' && WORD_LIST_MARKER.test(style) && this.wordMarker === null) {
      frame.wordMarker = { text: '' };
      this.wordMarker = frame.wordMarker;
    }
    if (name === 'tr') frame.row = { cells: [] };
    if (name === 'td' || name === 'th') {
      frame.outer = this.lines;
      this.lines = { list: [], gapDue: false };
    }

    if (frame.quote) this.quoteDepth++;
    if (frame.indent) this.listDepth++;
    if (frame.hidden) this.hiddenDepth++;
    if (frame.pre) {
      this.preDepth++;
      this.atPreStart = true;
    }
    this.frames.push(frame);
  }

  /** Closes the innermost open element. */
  private leave(): void {
    const frame = this.frames.pop();
    if (frame === undefined) return;
    if (frame.wordMarker !== undefined) {
      this.wordMarker = null;
      const marker = frame.wordMarker.text.replace(/[\s\u00a0]+/g, '');
      // Bullets arrive as a letter of a symbol font ("·", "o", "§"); numbers arrive as written ("1.", "a)").
      if (marker !== '') this.append(`${Array.from(marker).length === 1 && !/[0-9]/.test(marker) ? BULLET : marker} `);
    }
    if (frame.link !== undefined) {
      this.link = null;
      const label = frame.link.text.replace(/\s+/g, ' ').trim();
      const target = linkTarget(frame.link.href);
      if (target !== '' && !showsTarget(label, target)) {
        const shown = label === '' ? target : `(${target})`;
        this.append(this.current === '' || this.current.endsWith(' ') ? shown : ` ${shown}`);
      }
    }
    if (frame.block) this.endLine(false);
    if (frame.outer !== undefined) {
      const cell = this.lines.list;
      this.lines = frame.outer;
      this.frames.findLast((open) => open.row !== undefined)?.row?.cells.push(cell);
    }
    if (frame.row !== undefined) this.endRow(frame.row.cells);
    if (frame.item) this.marker = null;
    if (frame.quote) this.quoteDepth--;
    if (frame.indent) this.listDepth--;
    if (frame.hidden) this.hiddenDepth--;
    if (frame.pre) this.preDepth--;
    if (frame.spaced) this.lines.gapDue = true;
  }

  /** A row of single-line cells becomes one line; otherwise its cells follow one another. */
  private endRow(row: BodyLine[][]): void {
    const cells = row.map(trimBlankEnds).filter((cell) => cell.length > 0);
    if (cells.length > 1 && cells.every((cell) => cell.length === 1 && cell[0].marker === '')) {
      this.emit({ ...cells[0][0], text: cells.map((cell) => cell[0].text.trim()).join(' | ') });
    } else {
      for (const cell of cells) for (const line of cell) this.emit(line);
    }
  }

  private text(raw: string): void {
    if (this.hiddenDepth > 0 || raw === '') return;
    const decoded = decodeHtmlEntities(raw);
    if (this.wordMarker !== null) {
      this.wordMarker.text += decoded;
      return;
    }
    if (this.preDepth > 0) {
      // The line break right after <pre> is not part of its text (HTML standard).
      const lines = (this.atPreStart ? decoded.replace(/^\r?\n/, '') : decoded).split(/\r\n|\r|\n/);
      this.atPreStart = false;
      lines.forEach((line, index) => {
        if (index > 0) this.endLine(true);
        this.append(line);
      });
      return;
    }
    let text = decoded.replace(HTML_SPACES, ' ');
    if (text.startsWith(' ') && (this.current === '' || this.current.endsWith(' '))) text = text.slice(1);
    this.append(text);
  }

  private append(text: string): void {
    if (text === '') return;
    this.current += text;
    this.open = true;
    if (this.link !== null) this.link.text += text;
  }

  /**
   * Ends the line being written. A `hard` end (a line break) leaves a line even when nothing was
   * written; the end of a block does not, which is why a line break that closes a block adds no
   * blank line, as in a browser.
   */
  private endLine(hard: boolean): void {
    if (this.hiddenDepth > 0) return;
    if (!hard && !this.open) return;
    // A hard space keeps a line open (an empty Outlook paragraph holds one) but is shown as a plain space.
    const text = this.current.replace(/\u00a0/g, ' ').replace(/ +$/, '');
    this.current = '';
    this.open = false;
    this.atPreStart = false;
    const marker = text === '' || this.marker === null ? '' : this.marker;
    if (marker !== '') this.marker = null;
    this.emit({ text, quote: this.quoteDepth, list: this.listDepth, marker });
  }

  private emit(line: BodyLine): void {
    const { list } = this.lines;
    if (this.lines.gapDue && list.length > 0 && !isBlank(list[list.length - 1]) && !isBlank(line)) {
      list.push({ text: '', quote: line.quote, list: line.list, marker: '' });
    }
    this.lines.gapDue = false;
    list.push(line);
  }
}

/**
 * The text of an HTML body, line by line, for a reader that shows no HTML: paragraphs and line
 * breaks as lines, lists with bullets or numbers, quoted replies and list levels as depths, each
 * table row on a line when its cells are short, links as "text (address)". Scripts, styles,
 * images and hidden elements are left out. There is no DOM in a worker, so the markup is read by
 * a scanner of its own that follows HTML's rules for unclosed and misnested tags.
 */
export function htmlLines(html: string): BodyLine[] {
  return new Converter().convert(html);
}

/** A plain-text body as lines; it has no structure to keep besides its line breaks. */
export function textLines(text: string): BodyLine[] {
  const lines = text
    .split(/\r\n|[\r\n\f\v\u2028\u2029]/)
    .map((line) => ({ text: line.replace(/[ \t]+$/, ''), quote: 0, list: 0, marker: '' }));
  return trimBlankEnds(lines);
}

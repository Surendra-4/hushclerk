import { createNsScanner, escapeAttr, type NsScanner } from '@odt/xml';
import { nextInside, readLeaf, skipElement } from '../common/elements';
import { BOUND_TEXT } from '../common/properties';
import type { PartSession, ScopeBuilder, ScopeOptions } from '../core/contract';
import type { MatchLocation } from '../types';
import { vocabularyOf, type Role, type Vocabulary } from './vocabulary';

/** Finer locations and scope settings for a rich-text walk. */
export interface RichTextOptions {
  /** Where a paragraph in a table cell is. Default: the base location. */
  table?: MatchLocation;
  /** Where a paragraph in a text box is. Default: the base label with kind 'text-box'. */
  textBox?: MatchLocation;
  /** Where WordArt of the old kind is, a text watermark included. Default: where a text box is. */
  wordArt?: MatchLocation;
  /** Given to every scope: the group the part's text forms, or the group it echoes. */
  scope?: ScopeOptions;
}

/**
 * Called at each start tag outside a paragraph, for what a part holds besides rich text. It may
 * read the element with the scanner, as far as its end tag, and then returns true.
 */
export type Visitor = (scanner: NsScanner) => boolean;

/** An open element the walker comes back to at its end tag. `scope` is where the text directly inside it goes. */
type Frame =
  | { depth: number; role: 'paragraph'; scope: ScopeBuilder; where: MatchLocation }
  // Text directly inside a drawing, a table cell or an alternate belongs to no paragraph.
  | { depth: number; role: 'object' | 'cell' | 'alternates'; scope: null }
  | { depth: number; role: 'bound'; scope: ScopeBuilder | null };

/** An open run, with the key of its formatting: runs with equal keys look the same. */
interface Run {
  depth: number;
  format: string;
}

const CHARACTERS = { tab: '\t', 'line-break': '\n', hyphen: '-', 'soft-hyphen': '' } as const;

/** Attributes of DrawingML run properties that do not show: the language, and what the spelling checker left. */
const UNSEEN_ATTRIBUTES: ReadonlySet<string> = new Set([
  'lang',
  'altLang',
  'err',
  'dirty',
  'noProof',
  'smtClean',
  'smtId',
]);
/** Their counterparts among WordprocessingML run properties, and the record of the formatting before a tracked change. */
const UNSEEN_PROPERTIES: ReadonlySet<string> = new Set(['lang', 'noProof', 'rPrChange']);

const FILLED_FROM_PROPERTIES =
  'this field is filled in from the document properties, so include document properties to change it';

/**
 * Walks a part and opens a scope for every WordprocessingML or DrawingML paragraph in it.
 * `where` is the location of a paragraph that is neither in a table cell nor in a text box.
 */
export function walkParagraphs(
  session: PartSession,
  where: MatchLocation,
  options: RichTextOptions,
  visit?: Visitor,
): void {
  new Walker(session, where, options, visit).run();
}

class Walker {
  private readonly scanner: NsScanner;
  private readonly vocabularies = new Map<string, Vocabulary | undefined>();
  private readonly frames: Frame[] = [];
  private readonly runs: Run[] = [];
  private readonly table: MatchLocation;
  private readonly textBox: MatchLocation;
  private readonly wordArt: MatchLocation;
  /** Paragraphs that are open. Above zero, a new paragraph sits in a text box. */
  private paragraphs = 0;
  private cells = 0;
  /** Open content controls that are bound to stored data. */
  private bound = 0;
  /** Depth of the content-control settings read last, when they bind the control to stored data. */
  private bindingAt = 0;

  constructor(
    private readonly session: PartSession,
    private readonly where: MatchLocation,
    private readonly options: RichTextOptions,
    private readonly visit: Visitor | undefined,
  ) {
    this.scanner = createNsScanner(session.src);
    this.table = options.table ?? where;
    this.textBox = options.textBox ?? { kind: 'text-box', label: where.label };
    this.wordArt = options.wordArt ?? this.textBox;
  }

  run(): void {
    const { scanner } = this;
    while (scanner.next()) {
      if (scanner.kind === 'open' || scanner.kind === 'empty') this.start();
      else if (scanner.kind === 'close') this.end();
    }
  }

  private start(): void {
    const { scanner, session } = this;
    const empty = scanner.kind === 'empty';
    if (!empty && this.paragraphs === 0 && this.visit?.(scanner) === true) return;
    const role = this.role();
    if (role === undefined) return;
    const depth = scanner.depth;
    const scope = this.frames.at(-1)?.scope ?? null;

    switch (role) {
      case 'paragraph': {
        const where = this.paragraphs > 0 ? this.textBox : this.cells > 0 ? this.table : this.where;
        const opened = this.bound > 0 ? this.boundText(where) : session.scope(where, this.options.scope);
        if (empty) {
          opened.close();
        } else {
          this.frames.push({ depth, role, scope: opened, where });
          this.paragraphs += 1;
        }
        return;
      }
      case 'run':
        // A run is plain until its properties say otherwise, and plain runs all look the same.
        if (!empty) this.runs.push({ depth, format: '' });
        return;
      case 'run-properties': {
        const run = this.runs.at(-1);
        if (run?.depth === depth - 1) run.format = this.readFormat();
        return;
      }
      case 'cell':
        if (empty) return;
        this.frames.push({ depth, role, scope: null });
        this.cells += 1;
        return;
      case 'alternates':
        if (empty) return;
        session.beginAlternates();
        // Whatever the branches hold stands in the paragraph as one object, however many times it is stored.
        scope?.boundary();
        this.frames.push({ depth, role, scope: null });
        return;
      case 'fallback': {
        const parent = this.frames.at(-1);
        if (parent?.role === 'alternates' && parent.depth === depth - 1) session.fallbackBranch();
        return;
      }
      case 'object':
        if (scope === null) return;
        scope.boundary();
        if (!empty) this.frames.push({ depth, role, scope: null });
        return;
      case 'boundary':
        scope?.boundary();
        skipElement(scanner);
        return;
      case 'skip':
        skipElement(scanner);
        return;
      case 'control-settings':
        this.bindingAt = this.readsBinding() ? depth : 0;
        return;
      case 'control-content': {
        const bound = this.bindingAt === depth;
        this.bindingAt = 0;
        if (!bound || empty || this.bound > 0) return;
        const paragraph = this.frames.at(-1);
        let own: ScopeBuilder | null = null;
        if (paragraph?.role === 'paragraph') {
          // The control's text is one stored value, matched apart from the text on either side of it.
          paragraph.scope.boundary();
          own = this.boundText(paragraph.where);
        }
        this.frames.push({ depth, role: 'bound', scope: own });
        this.bound += 1;
        return;
      }
      case 'word-art': {
        const text = scanner.attrs().find((attribute) => attribute.name === 'string');
        if (text === undefined || text.value === '') return;
        const art = session.scope(this.wordArt, this.options.scope);
        art.text({ start: text.start, end: text.end, text: text.value, encode: escapeAttribute });
        art.close();
        return;
      }
      case 'text':
      case 'spaced-text': {
        if (empty || scope === null) return;
        const tag = { start: scanner.start, end: scanner.end };
        const text = readLeaf(scanner);
        if (text === undefined) {
          scope.boundary();
        } else if (text.text !== '') {
          const format = this.runs.at(-1)?.format;
          scope.text(role === 'spaced-text' ? { ...text, format, spaceTag: tag } : { ...text, format });
        }
        return;
      }
      default: {
        if (scope === null) return;
        const char = role === 'break' ? this.breakCharacter() : CHARACTERS[role];
        const from = scanner.start;
        skipElement(scanner);
        if (char === null) scope.boundary();
        else scope.char(from, scanner.end, char);
      }
    }
  }

  private end(): void {
    const depth = this.scanner.depth;
    if (this.runs.at(-1)?.depth === depth) {
      this.runs.pop();
      return;
    }
    const frame = this.frames.at(-1);
    if (frame === undefined || frame.depth !== depth) return;
    this.frames.pop();
    frame.scope?.close();
    if (frame.role === 'paragraph') this.paragraphs -= 1;
    else if (frame.role === 'cell') this.cells -= 1;
    else if (frame.role === 'bound') this.bound -= 1;
    else if (frame.role === 'alternates') this.session.endAlternates();
  }

  private role(): Role | undefined {
    const { ns, local } = this.scanner;
    let vocabulary = this.vocabularies.get(ns);
    if (vocabulary === undefined && !this.vocabularies.has(ns)) {
      vocabulary = vocabularyOf(ns);
      this.vocabularies.set(ns, vocabulary);
    }
    return vocabulary?.get(local);
  }

  /** The character a w:br stands for; null for a page or column break, which no text runs across. */
  private breakCharacter(): string | null {
    const { scanner } = this;
    const type = scanner.attrNs(scanner.ns, 'type');
    return type === undefined || type === 'textWrapping' ? '\n' : null;
  }

  /**
   * Reads the run properties the scanner is on to their end tag and gives the key of the look
   * they make: the attributes in a fixed order (DrawingML) and the child elements as written
   * (both vocabularies), without the ones that do not show.
   */
  private readFormat(): string {
    const { scanner } = this;
    const { src } = this.session;
    const attributes = scanner
      .attrs()
      .filter((attribute) => !UNSEEN_ATTRIBUTES.has(attribute.name))
      .map((attribute) => `${attribute.name}=${attribute.value}`)
      .sort();
    let key = attributes.join(' ');
    if (scanner.kind !== 'open') return key;
    const depth = scanner.depth;
    while (nextInside(scanner, depth)) {
      if (scanner.kind !== 'open' && scanner.kind !== 'empty') continue;
      const shows = !UNSEEN_PROPERTIES.has(scanner.local);
      const from = scanner.start;
      skipElement(scanner);
      if (shows) key += src.slice(from, scanner.end);
    }
    return key;
  }

  /** Reads the settings of a content control to their end tag; true when they bind it to stored data. */
  private readsBinding(): boolean {
    const { scanner } = this;
    if (scanner.kind !== 'open') return false;
    const depth = scanner.depth;
    let bound = false;
    while (nextInside(scanner, depth)) {
      // w:dataBinding, or w15:dataBinding on the control types Word 2013 added.
      if (scanner.local === 'dataBinding') bound = true;
    }
    return bound;
  }

  /**
   * The scope for text in a content control that is bound to stored data. A reader refills such
   * a control from the data when it opens the file, as the format tells it to (LibreOffice does),
   * so the text can only change together with the data. With document properties included the
   * data is changed too: the text joins the group the stored values echo, and a value follows the
   * control that shows it. Without them the text is left alone, and what a rule would have
   * matched is reported.
   */
  private boundText(where: MatchLocation): ScopeBuilder {
    const { session, options } = this;
    if (!session.options.documentProperties) return leftUnchanged(session, where);
    return session.scope(where, { ...options.scope, group: BOUND_TEXT });
  }
}

/** Collects text that is not to be changed and reports it, in place of a scope that would offer it. */
function leftUnchanged(session: PartSession, where: MatchLocation): ScopeBuilder {
  let text = '';
  const report = (): void => {
    if (text !== '') session.leftUnchanged(where, text, FILLED_FROM_PROPERTIES);
    text = '';
  };
  return {
    text(slot) {
      text += slot.text;
    },
    char(_start, _end, char) {
      text += char;
    },
    boundary: report,
    close: report,
  };
}

/** Escapes text for an attribute value, whichever quote the source wraps the value in. */
function escapeAttribute(text: string): string {
  return escapeAttr(text).replaceAll("'", '&apos;');
}

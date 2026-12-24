import { canonicalNs, NS_DRAWING, NS_MARKUP_COMPATIBILITY, NS_MATH, NS_WORD } from '../core/namespaces';

const NS_VML = 'urn:schemas-microsoft-com:vml';

/**
 * What an element means to the text of the paragraph around it. An element without a role is
 * transparent: the walker reads through it, so the runs inside a hyperlink, a smart tag or a
 * tracked insertion belong to the paragraph, and marks such as bookmarks and spelling errors do
 * not interrupt its text.
 *
 * Only an element with a text role has its character data read. Field codes (w:instrText) and
 * deleted text (w:delText) therefore need no role to be left out: they hold no text element, no
 * character element and no paragraph.
 */
export type Role =
  | 'paragraph'
  /** A run: the text in it is shown in one formatting. */
  | 'run'
  /** The formatting of the run it is a child of. */
  | 'run-properties'
  /** Its character data is text, and the element must say xml:space="preserve" to keep a space at either end. */
  | 'spaced-text'
  /** Its character data is text, spaces included. */
  | 'text'
  | 'tab'
  | 'line-break'
  /** w:br: a line break, or a page or column break that cuts the text. */
  | 'break'
  | 'hyphen'
  | 'soft-hyphen'
  /** Shows something that is not text; nothing inside it is read. */
  | 'boundary'
  /** A boundary that may hold paragraphs of its own: the text boxes of a drawing. */
  | 'object'
  /** Neither text nor an interruption; nothing inside it is read. */
  | 'skip'
  | 'cell'
  /** The settings of a content control, which say whether it is bound to stored data. */
  | 'control-settings'
  | 'control-content'
  /** WordArt of the old kind, which is also how Word stores a text watermark: its text is an attribute. */
  | 'word-art'
  | 'alternates'
  | 'fallback';

export type Vocabulary = ReadonlyMap<string, Role>;

function vocabulary(roles: Partial<Record<Role, readonly string[]>>): Vocabulary {
  const byName = new Map<string, Role>();
  for (const [role, names] of Object.entries(roles) as [Role, readonly string[]][]) {
    for (const name of names) byName.set(name, role);
  }
  return byName;
}

const WORD = vocabulary({
  paragraph: ['p'],
  run: ['r'],
  'run-properties': ['rPr'],
  'spaced-text': ['t'],
  tab: ['tab'],
  break: ['br'],
  'line-break': ['cr'],
  hyphen: ['noBreakHyphen'],
  'soft-hyphen': ['softHyphen'],
  cell: ['tc'],
  'control-settings': ['sdtPr'],
  'control-content': ['sdtContent'],
  // Marks that Word renders as a symbol, a number or a date of its own making.
  boundary: [
    'sym',
    'ptab',
    'footnoteReference',
    'endnoteReference',
    'footnoteRef',
    'endnoteRef',
    'separator',
    'continuationSeparator',
    'pgNum',
    'dayShort',
    'monthShort',
    'yearShort',
    'dayLong',
    'monthLong',
    'yearLong',
    'contentPart',
  ],
  object: ['drawing', 'pict', 'object'],
  skip: [
    // Holds the tab stops (w:tabs/w:tab), which are not tab characters.
    'pPr',
    // A tracked deletion and the old place of moved text: besides w:delText they can hold tabs,
    // line breaks, marks and whole text boxes, none of which is in the document any more.
    'del',
    'moveFrom',
    // The phonetic guide above ruby text, which is made of ordinary runs.
    'rt',
  ],
});

const DRAWING = vocabulary({
  paragraph: ['p'],
  // A field (a slide number, a date) is formatted and worded like a run.
  run: ['r', 'fld'],
  'run-properties': ['rPr'],
  text: ['t'],
  'line-break': ['br'],
});

const MATH = vocabulary({ boundary: ['oMath', 'oMathPara'] });

const MARKUP_COMPATIBILITY = vocabulary({ alternates: ['AlternateContent'], fallback: ['Fallback'] });

const VML = vocabulary({ 'word-art': ['textpath'] });

const VOCABULARIES: ReadonlyMap<string, Vocabulary> = new Map([
  [NS_WORD, WORD],
  [NS_DRAWING, DRAWING],
  [NS_MATH, MATH],
  [NS_MARKUP_COMPATIBILITY, MARKUP_COMPATIBILITY],
  [NS_VML, VML],
]);

/** The roles of the elements in a namespace, Transitional or Strict; undefined when it has none. */
export function vocabularyOf(ns: string): Vocabulary | undefined {
  return VOCABULARIES.get(canonicalNs(ns));
}

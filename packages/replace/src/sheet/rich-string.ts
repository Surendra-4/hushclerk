import type { NsScanner } from '@odt/xml';
import { readLeaf, skipElement, type LeafText } from '../common/elements';
import type { TextLimit, TextSlot } from '../core/contract';
import { decodeXstring, encodeXstring } from './xstring';

/** The echo group that all cell text forms: the labels a chart caches are copies of it. */
export const CELL_TEXT = 'cells';

/** Text that begins or ends with white space, which Excel drops from a `t` that lacks xml:space="preserve". */
const OUTER_SPACE = /^[ \t\r\n]|[ \t\r\n]$/;

const GUIDES_REASON =
  'it has phonetic guides (furigana) that are tied to positions in its formatted text; change it in Excel';

/** The most text a cell or a note holds; a rich string is given to the session with this limit. */
export const CELL_LIMIT: TextLimit = {
  length: 32_767,
  reason: 'the text would grow past the 32,767 characters Excel allows there; change it in Excel',
};

/** The text of a rich string, as the slots a replacement can be written into. */
export interface RichString {
  slots: TextSlot[];
  /** Set when the text must stay as it is: the reason, worded to complete "… was left unchanged:". */
  fixed: string | undefined;
}

/**
 * Reads a rich string (CT_Rst: a shared string item, an inline string, the text of a note) from
 * its start tag through its end tag. Plain text (`t`) is one slot; formatted text is a slot for
 * every run (`r`), so that a phrase split by formatting is still found in one piece.
 *
 * Phonetic guides (`rPh`) are the reading of the text, not text, and are never matched. Each one
 * names the characters it belongs to by position, so the guides are only right while the text up
 * to the last of those characters stays as it was. When a replacement changes that stretch of a
 * plain string, its guides are removed with the old text. The runs of a formatted string are
 * written one by one, with no way to remove the guides behind them, so a formatted string with
 * guides is fixed.
 */
export function readRichString(scanner: NsScanner): RichString {
  const { src, ns, depth } = scanner;
  const slots: TextSlot[] = [];
  let plain: { slot: TextSlot; closeEnd: number } | undefined;
  let runs = 0;
  // How many characters from the start of the text the guides reach, and where the last one ends in the source.
  let guided = 0;
  let guidesEnd = -1;
  while (scanner.next()) {
    const kind = scanner.kind;
    if (kind === 'close' && scanner.depth === depth) break;
    if (kind !== 'open') continue;
    const local = scanner.ns === ns ? scanner.local : '';
    if (local === 't') {
      const slot = plainSlot(scanner);
      if (slot !== undefined) {
        slots.push(slot);
        plain = { slot, closeEnd: scanner.end };
      }
    } else if (local === 'r') {
      const slot = runSlot(scanner);
      if (slot !== undefined) slots.push(slot);
      runs += 1;
    } else if (local === 'rPh') {
      // eb is the index just past the last character the guide belongs to.
      const reach = Number(scanner.attr('eb'));
      guided = Number.isInteger(reach) ? Math.max(guided, reach) : Number.POSITIVE_INFINITY;
      skipElement(scanner);
      guidesEnd = scanner.end;
    } else {
      skipElement(scanner);
    }
  }
  if (guidesEnd < 0) return { slots, fixed: undefined };
  if (runs > 0) return { slots, fixed: GUIDES_REASON };
  if (plain !== undefined) {
    const { slot, closeEnd } = plain;
    const textEnd = slot.end;
    const stretch = slot.text.slice(0, guided);
    // The slot now reaches past the end tag to the last guide, which is written back or left out.
    slot.end = guidesEnd;
    slot.encode = (text) =>
      encodeXstring(text) + src.slice(textEnd, text.slice(0, guided) === stretch ? guidesEnd : closeEnd);
  }
  return { slots, fixed: undefined };
}

function plainSlot(scanner: NsScanner): TextSlot | undefined {
  const spaceTag = { start: scanner.start, end: scanner.end };
  const leaf = readLeaf(scanner);
  if (leaf === undefined || leaf.text === '') return undefined;
  return { start: leaf.start, end: leaf.end, text: decodeXstring(leaf.text), encode: encodeXstring, spaceTag };
}

/**
 * The slot of one formatted run, read from its start tag through its end tag.
 *
 * The slot is the whole `r` element, not just the text in it: a run that a replacement leaves
 * without text has to go, because Excel does not allow a rich-text run of no characters. With
 * text, the run is written back as it was around it.
 */
function runSlot(scanner: NsScanner): TextSlot | undefined {
  const { src, ns, depth, start } = scanner;
  let tag: { start: number; end: number } | undefined;
  let leaf: LeafText | undefined;
  while (scanner.next()) {
    if (scanner.kind === 'close' && scanner.depth === depth) break;
    if (scanner.kind !== 'open') continue;
    if (tag === undefined && scanner.ns === ns && scanner.local === 't') {
      tag = { start: scanner.start, end: scanner.end };
      leaf = readLeaf(scanner);
    } else {
      skipElement(scanner);
    }
  }
  const end = scanner.end;
  if (tag === undefined || leaf === undefined || leaf.text === '') return undefined;
  const textTag = tag;
  const textEnd = leaf.end;
  return {
    start,
    end,
    text: decodeXstring(leaf.text),
    encode: (text) => {
      if (text === '') return '';
      const startTag = src.slice(textTag.start, textTag.end);
      return (
        src.slice(start, textTag.start) +
        (OUTER_SPACE.test(text) ? preservingSpace(startTag) : startTag) +
        encodeXstring(text) +
        src.slice(textEnd, end)
      );
    },
  };
}

/** A `t` start tag with xml:space="preserve", added after the name unless the tag already has the attribute. */
function preservingSpace(startTag: string): string {
  if (/\sxml:space\s*=/.test(startTag)) return startTag;
  return startTag.replace(/^<[^\s/>]+/, '$& xml:space="preserve"');
}

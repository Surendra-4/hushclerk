import type { Glyph, GlyphPosition } from 'fontkit/core';
import type { FontFace } from './font-face';

/** One glyph placed by the font's positioning tables; distances in thousandths of the font size. */
export interface ShapedGlyph {
  /** Its number in the font file. */
  id: number;
  /** Its own advance width, which is how far a PDF moves on after drawing it. */
  natural: number;
  /** How far the pen should move on after it: `natural` adjusted by kerning. */
  advance: number;
  /** Where it is drawn relative to the pen. */
  dx: number;
  dy: number;
}

/**
 * The smallest stretch of text whose glyphs belong together: a letter, a letter with its marks, a
 * ligature, an Indic syllable whose glyphs change order. Lines break between clusters only.
 * Clusters are shared between lines and documents and never changed.
 */
export interface Cluster {
  /** The characters the cluster stands for. */
  readonly text: string;
  /** How many characters (code points) that is. */
  readonly length: number;
  readonly glyphs: readonly ShapedGlyph[];
  /** In thousandths of the font size. */
  readonly width: number;
  /** The cluster is one glyph that stands for exactly `text`, so a ToUnicode entry can say what it is. */
  readonly single: boolean;
}

/** More characters than this in one cluster means the glyphs and the text have lost step. */
const MAX_CLUSTER = 48;

/**
 * Bounds of the memo of shaped words. Shaping is by far the most expensive step and the same
 * words come back in every message, so a memo makes a long export several times faster.
 */
const MEMO_WORD_LENGTH = 32;
const MEMO_WORDS = 10_000;

const SPACE = 0x20;
const ZERO_WIDTH_NON_JOINER = 0x200c;
const ZERO_WIDTH_JOINER = 0x200d;
/** Prefix of memo keys for right-to-left text, which shapes differently. */
const RTL_KEY = '\u200f';

const memos = new WeakMap<FontFace, Map<string, readonly Cluster[]>>();

/** A glyph as the shaper returns it, with its position. */
interface Placed {
  glyph: Glyph;
  position: GlyphPosition;
}

/** A shaper acts on a joiner and then swaps it for a space glyph without width; this is how it is found again. */
function comparable(codePoint: number): number {
  return codePoint === ZERO_WIDTH_JOINER || codePoint === ZERO_WIDTH_NON_JOINER ? SPACE : codePoint;
}

/** Whether the glyphs' characters are the next ones of `codes` from `from`, in any order. */
function sameCharacters(bag: number[], codes: readonly number[], from: number): boolean {
  if (bag.length === 1) return comparable(bag[0]) === codes[from];
  const found = bag.map(comparable).sort((a, b) => a - b);
  const expected = codes.slice(from, from + bag.length).sort((a, b) => a - b);
  return found.every((codePoint, index) => codePoint === expected[index]);
}

function layout(face: FontFace, chars: readonly string[], rtl: boolean): Placed[] {
  const run = face.kit.layout(chars.join(''), undefined, undefined, undefined, rtl ? 'rtl' : 'ltr');
  return run.glyphs.map((glyph, index) => ({ glyph, position: run.positions[index] }));
}

function cluster(face: FontFace, placed: readonly Placed[], chars: readonly string[]): Cluster {
  const { scale } = face;
  const text = chars.join('');
  let width = 0;
  const glyphs = placed.map(({ glyph, position }) => {
    width += position.xAdvance * scale;
    return {
      id: glyph.id,
      natural: glyph.advanceWidth * scale,
      advance: position.xAdvance * scale,
      dx: position.xOffset * scale,
      dy: Math.round(position.yOffset * scale),
    };
  });
  const single = placed.length === 1 && String.fromCodePoint(...placed[0].glyph.codePoints) === text;
  return { text, length: chars.length, glyphs, width, single };
}

/**
 * Shapes a word and matches its glyphs to the characters they came from, cluster by cluster. A
 * glyph names its characters but not their place, so glyphs are gathered until together they
 * name exactly the next characters. Null when glyphs and text cannot be matched that way.
 */
function clustersOf(face: FontFace, chars: readonly string[], rtl: boolean): Cluster[] | null {
  const placed = layout(face, chars, rtl);
  const codes = chars.map((char) => comparable(char.codePointAt(0) ?? 0));
  const clusters: Cluster[] = [];
  let taken = 0;
  let open: Placed[] = [];
  let bag: number[] = [];
  for (let i = 0; i < placed.length; i++) {
    open.push(placed[i]);
    bag.push(...placed[i].glyph.codePoints);
    // A glyph without characters (a dot split off its letter, say) waits for the glyph it belongs to.
    if (placed[i].glyph.codePoints.length === 0) continue;
    // Right-to-left glyphs come as drawn, last character first.
    const from = rtl ? chars.length - taken - bag.length : taken;
    if (bag.length > MAX_CLUSTER || from < 0 || from + bag.length > chars.length) return null;
    if (!sameCharacters(bag, codes, from)) continue;
    // Left to right, such glyphs follow their letter instead.
    while (!rtl && i + 1 < placed.length && placed[i + 1].glyph.codePoints.length === 0) open.push(placed[++i]);
    clusters.push(cluster(face, open, chars.slice(from, from + bag.length)));
    taken += bag.length;
    open = [];
    bag = [];
  }
  if (bag.length > 0 || taken !== chars.length) return null;
  if (open.length > 0) {
    // Glyphs without characters at the very end join the cluster before them.
    const last = clusters.pop();
    if (last === undefined) return null;
    const rest = cluster(face, open, []);
    clusters.push({ ...last, glyphs: [...last.glyphs, ...rest.glyphs], width: last.width + rest.width, single: false });
  }
  return clusters;
}

/**
 * Shapes a stretch of text in one font, given character by character, into clusters in the
 * order they are drawn from left to right: for right-to-left text that is last character first.
 * Glyphs are placed as the font's tables ask: kerning within words, and marks moved onto their
 * bases. Words are shaped one at a time and remembered. A word whose glyphs cannot be matched to
 * its characters becomes one cluster, so the damage stays inside it.
 */
export function shapeText(face: FontFace, chars: readonly string[], rtl: boolean): Cluster[] {
  let memo = memos.get(face);
  if (memo === undefined) {
    memo = new Map();
    memos.set(face, memo);
  }
  const words: (readonly Cluster[])[] = [];
  for (let start = 0; start < chars.length; ) {
    const space = chars[start] === ' ';
    let end = start + 1;
    while (end < chars.length && (chars[end] === ' ') === space) end++;
    const word = chars.slice(start, end);
    const key = rtl ? RTL_KEY + word.join('') : word.join('');
    let shaped = memo.get(key);
    if (shaped === undefined) {
      shaped = clustersOf(face, word, rtl) ?? [{ ...cluster(face, layout(face, word, rtl), word), single: false }];
      if (word.length <= MEMO_WORD_LENGTH && memo.size < MEMO_WORDS) memo.set(key, shaped);
    }
    words.push(shaped);
    start = end;
  }
  return (rtl ? words.reverse() : words).flat();
}

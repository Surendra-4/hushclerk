/**
 * The Unicode Bidirectional Algorithm (UAX #9) for one paragraph, in the form mail needs: text
 * that mixes right-to-left scripts with left-to-right words and numbers. Explicit embedding and
 * isolate controls are not interpreted (they are stripped before layout) and bracket pairs get no
 * special treatment, so rules X1-X10 and N0 are left out; the rest follows the standard's rules
 * by name.
 */

type BidiClass = 'L' | 'R' | 'AL' | 'EN' | 'AN' | 'ES' | 'ET' | 'CS' | 'NSM' | 'WS' | 'ON';

/** Hebrew, Arabic and the other right-to-left blocks. A paragraph without any of these needs no reordering. */
const RTL_TEXT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

const LETTER = /^\p{L}$/u;
const MARK = /^\p{M}$/u;
const DECIMAL_DIGIT = /^\p{Nd}$/u;
const CURRENCY = /^\p{Sc}$/u;
const WHITE_SPACE = /^\p{White_Space}$/u;

const MIRRORS = new Map<number, number>();
for (const pair of ['()', '[]', '{}', '<>', '«»', '‹›']) {
  const [open, close] = [pair.codePointAt(0) ?? 0, pair.codePointAt(1) ?? 0];
  MIRRORS.set(open, close).set(close, open);
}

function inRange(codePoint: number, first: number, last: number): boolean {
  return codePoint >= first && codePoint <= last;
}

function isArabicLetterBlock(codePoint: number): boolean {
  return (
    inRange(codePoint, 0x0600, 0x07bf) ||
    inRange(codePoint, 0x0860, 0x08ff) ||
    inRange(codePoint, 0xfb50, 0xfdff) ||
    inRange(codePoint, 0xfe70, 0xfeff) ||
    inRange(codePoint, 0x1ee00, 0x1eeff)
  );
}

function isRightToLeftBlock(codePoint: number): boolean {
  return (
    inRange(codePoint, 0x0590, 0x05ff) ||
    inRange(codePoint, 0x07c0, 0x085f) ||
    inRange(codePoint, 0xfb1d, 0xfb4f) ||
    inRange(codePoint, 0x10800, 0x10fff) ||
    inRange(codePoint, 0x1e800, 0x1edff) ||
    inRange(codePoint, 0x1ef00, 0x1efff)
  );
}

function classOf(codePoint: number): BidiClass {
  const char = String.fromCodePoint(codePoint);
  if (MARK.test(char)) return 'NSM';
  if (inRange(codePoint, 0x0660, 0x0669) || codePoint === 0x066b || codePoint === 0x066c) return 'AN';
  if (DECIMAL_DIGIT.test(char) && !isRightToLeftBlock(codePoint)) return 'EN';
  if (isArabicLetterBlock(codePoint)) return codePoint === 0x060c ? 'CS' : 'AL';
  if (isRightToLeftBlock(codePoint)) return 'R';
  if (char === '+' || char === '-') return 'ES';
  if (char === '#' || char === '%' || char === '°' || char === '‰' || CURRENCY.test(char)) return 'ET';
  if (char === ',' || char === '.' || char === '/' || char === ':' || char === '\u00a0') return 'CS';
  if (WHITE_SPACE.test(char)) return 'WS';
  return LETTER.test(char) ? 'L' : 'ON';
}

/** The class a character acts as when neutrals around it are resolved: numbers side with right-to-left (N1). */
function strongSide(type: BidiClass): 'L' | 'R' | null {
  if (type === 'L') return 'L';
  return type === 'R' || type === 'EN' || type === 'AN' ? 'R' : null;
}

export interface BidiLevels {
  /** Embedding level of each character: even runs left to right, odd runs right to left. */
  levels: Uint8Array;
  /** Whether the paragraph as a whole runs right to left. */
  rtl: boolean;
}

/**
 * Resolves the embedding levels of a paragraph's characters. `base` fixes the paragraph direction
 * or, with 'auto', takes it from the first strong character (P2, P3). Returns null for a
 * paragraph without right-to-left characters, which is drawn in the order it is written.
 */
export function bidiLevels(text: string, codePoints: readonly number[], base: 'auto' | 'ltr'): BidiLevels | null {
  if (!RTL_TEXT.test(text)) return null;
  const types = codePoints.map(classOf);
  const first = types.find((type) => type === 'L' || type === 'R' || type === 'AL');
  const rtl = base === 'auto' && first !== undefined && first !== 'L';
  const paragraph: 'L' | 'R' = rtl ? 'R' : 'L';

  // W1-W3: marks take the type before them; a European number after Arabic letters is an Arabic
  // number; Arabic letters then count as plain right-to-left.
  let previous: BidiClass = paragraph;
  let lastStrong: BidiClass = paragraph;
  for (let i = 0; i < types.length; i++) {
    if (types[i] === 'NSM') types[i] = previous;
    if (types[i] === 'L' || types[i] === 'R' || types[i] === 'AL') lastStrong = types[i];
    if (types[i] === 'EN' && lastStrong === 'AL') types[i] = 'AN';
    previous = types[i];
  }
  for (let i = 0; i < types.length; i++) if (types[i] === 'AL') types[i] = 'R';

  // W4: a single separator between two numbers of the same kind joins them.
  for (let i = 1; i < types.length - 1; i++) {
    const [before, after] = [types[i - 1], types[i + 1]];
    if (types[i] === 'ES' && before === 'EN' && after === 'EN') types[i] = 'EN';
    if (types[i] === 'CS' && before === after && (before === 'EN' || before === 'AN')) types[i] = before;
  }
  // W5: terminators next to a European number join it.
  for (let i = 0; i < types.length; i++) {
    if (types[i] !== 'ET') continue;
    let end = i;
    while (end < types.length && types[end] === 'ET') end++;
    if ((i > 0 && types[i - 1] === 'EN') || (end < types.length && types[end] === 'EN')) types.fill('EN', i, end);
    i = end - 1;
  }
  // W6, W7: leftover separators are neutral; a European number after left-to-right text is part of it.
  lastStrong = paragraph;
  for (let i = 0; i < types.length; i++) {
    if (types[i] === 'ES' || types[i] === 'ET' || types[i] === 'CS') types[i] = 'ON';
    if (types[i] === 'L' || types[i] === 'R') lastStrong = types[i];
    if (types[i] === 'EN' && lastStrong === 'L') types[i] = 'L';
  }
  // N1, N2: neutrals between two sides of the same direction take it; others take the paragraph's.
  for (let i = 0; i < types.length; i++) {
    if (types[i] !== 'WS' && types[i] !== 'ON') continue;
    let end = i;
    while (end < types.length && (types[end] === 'WS' || types[end] === 'ON')) end++;
    const before = i > 0 ? strongSide(types[i - 1]) : paragraph;
    const after = end < types.length ? strongSide(types[end]) : paragraph;
    types.fill(before !== null && before === after ? before : paragraph, i, end);
    i = end - 1;
  }

  // I1, I2: right-to-left text sits one level above a left-to-right paragraph, numbers two; in a
  // right-to-left paragraph, left-to-right text and numbers sit one level above it.
  const levels = new Uint8Array(types.length);
  for (let i = 0; i < types.length; i++) {
    if (rtl) levels[i] = types[i] === 'R' ? 1 : 2;
    else levels[i] = types[i] === 'L' ? 0 : types[i] === 'R' ? 1 : 2;
  }
  return { levels, rtl };
}

/**
 * Puts the runs of one line into the order they are drawn in, left to right (L2): from the
 * highest level down to the lowest odd one, every stretch of runs at that level or above is
 * reversed. The characters inside a run are reversed by the shaper when its level is odd.
 */
export function visualOrder<T extends { level: number }>(runs: readonly T[]): T[] {
  const ordered = [...runs];
  const highest = Math.max(0, ...ordered.map((run) => run.level));
  for (let level = highest; level >= 1; level--) {
    for (let start = 0; start < ordered.length; start++) {
      if (ordered[start].level < level) continue;
      let end = start;
      while (end < ordered.length && ordered[end].level >= level) end++;
      ordered.splice(start, end - start, ...ordered.slice(start, end).reverse());
      start = end;
    }
  }
  return ordered;
}

/** The character to draw instead of `codePoint` in a right-to-left run (L4): brackets swap sides. */
export function mirrored(codePoint: number): number {
  return MIRRORS.get(codePoint) ?? codePoint;
}

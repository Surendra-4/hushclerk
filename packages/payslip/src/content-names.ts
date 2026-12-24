// PDF 32000-1, 7.2.2: the six white-space bytes, and the bytes that end a token without one.
const WHITE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIMITER = new Set(Array.from('()<>[]{}/%', (char) => char.charCodeAt(0)));

const PERCENT = 0x25;
const OPEN_PAREN = 0x28;
const CLOSE_PAREN = 0x29;
const SLASH = 0x2f;
const LESS = 0x3c;
const GREATER = 0x3e;
const BACKSLASH = 0x5c;

/**
 * The names a content stream mentions, as written: "F1" for "/F1 12 Tf", "Im3" for "/Im3 Do".
 * Every name counts, whichever operator it belongs to: keeping a resource too many costs a few
 * bytes, losing one loses a font or a picture.
 *
 * Returns null when the stream cannot be scanned with certainty: a string that never closes, or
 * an inline image, whose raw bytes cannot be told from operators without decoding it.
 */
export function contentNames(content: Uint8Array): Set<string> | null {
  const names = new Set<string>();
  const { length } = content;
  let at = 0;

  const tokenEnd = (from: number): number => {
    let end = from;
    while (end < length && !WHITE.has(content[end]) && !DELIMITER.has(content[end])) end++;
    return end;
  };

  while (at < length) {
    const byte = content[at];
    if (byte === PERCENT) {
      while (at < length && content[at] !== 0x0a && content[at] !== 0x0d) at++;
    } else if (byte === OPEN_PAREN) {
      let depth = 1;
      at++;
      while (at < length && depth > 0) {
        if (content[at] === BACKSLASH) at++;
        else if (content[at] === OPEN_PAREN) depth++;
        else if (content[at] === CLOSE_PAREN) depth--;
        at++;
      }
      if (depth > 0) return null;
    } else if (byte === LESS && content[at + 1] === LESS) {
      at += 2;
    } else if (byte === LESS) {
      const close = content.indexOf(GREATER, at);
      if (close === -1) return null;
      at = close + 1;
    } else if (byte === SLASH) {
      const end = tokenEnd(at + 1);
      // One character per byte, as pdf-lib reads the names of the resource dictionary.
      let name = '';
      for (let index = at + 1; index < end; index++) name += String.fromCharCode(content[index]);
      names.add(name);
      at = end;
    } else if (WHITE.has(byte) || DELIMITER.has(byte)) {
      at++;
    } else {
      const end = tokenEnd(at);
      // "BI" begins an inline image.
      if (end - at === 2 && byte === 0x42 && content[at + 1] === 0x49) return null;
      at = end;
    }
  }
  return names;
}

import { escapeText } from '@odt/xml';

/**
 * SpreadsheetML strings (ST_Xstring, ECMA-376 Part 1 §22.9.2.19) write a character XML cannot
 * carry as _xHHHH_: a carriage return is _x000D_. A literal underscore that would start such a
 * code is itself written _x005F_.
 */
const CODE = /_x([0-9A-Fa-f]{4})_/g;

/** An underscore that a reader would take for the start of a code, or a character that needs one. */
const NEEDS_CODE = /_(?=x[0-9A-Fa-f]{4}_)|[\u0000-\u0008\u000B-\u001F\uFFFE\uFFFF]/g;

/** The text a stored spreadsheet string stands for. */
export function decodeXstring(stored: string): string {
  if (!stored.includes('_x')) return stored;
  return stored.replace(CODE, (_code, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/** Writes text as the character data of a spreadsheet string: the inverse of decodeXstring, then XML escaping. */
export function encodeXstring(text: string): string {
  const coded = text.replace(
    NEEDS_CODE,
    (char) => `_x${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`,
  );
  return escapeText(coded);
}

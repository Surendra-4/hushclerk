import type { EscapeAttr, EscapeText } from './api';

/** What to write for each ASCII character: undefined keeps it, '' drops it. */
type AsciiTable = readonly (string | undefined)[];

function asciiTable(replacements: Record<number, string>): AsciiTable {
  const table = new Array<string | undefined>(128).fill(undefined);
  // XML 1.0 has no way to write the C0 controls other than tab, line feed and carriage return,
  // not even as character references.
  for (let control = 0; control < 32; control++) table[control] = '';
  table[9] = undefined;
  table[10] = undefined;
  for (const [unit, replacement] of Object.entries(replacements)) table[Number(unit)] = replacement;
  return table;
}

// A literal carriage return would reach the reader as a line feed (XML 1.0 §2.11), so it is
// always written as a reference.
const TEXT = asciiTable({ 13: '&#13;', 38: '&amp;', 60: '&lt;', 62: '&gt;' });

// Literal tabs and line feeds in an attribute value reach the reader as spaces (§3.3.3).
const ATTRIBUTE = asciiTable({
  9: '&#9;',
  10: '&#10;',
  13: '&#13;',
  34: '&quot;',
  38: '&amp;',
  60: '&lt;',
  62: '&gt;',
});

function escape(text: string, table: AsciiTable): string {
  let out = '';
  let last = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    let replacement = '';
    if (unit < 128) {
      const entry = table[unit];
      if (entry === undefined) continue;
      replacement = entry;
    } else if (unit < 0xd800 || (unit > 0xdfff && unit < 0xfffe)) {
      continue;
    } else if (unit <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        i++;
        continue;
      }
    }
    out += text.slice(last, i) + replacement;
    last = i + 1;
  }
  return last === 0 ? text : out + text.slice(last);
}

/**
 * Escapes text for element content: `&`, `<` and `>` as entities, a carriage return as `&#13;`.
 * Characters XML 1.0 cannot carry are dropped: C0 controls other than tab, line feed and carriage
 * return, U+FFFE, U+FFFF and unpaired surrogates.
 */
export const escapeText: EscapeText = (text) => escape(text, TEXT);

/**
 * Escapes text for a double-quoted attribute value: as escapeText, plus `"` as an entity and tab,
 * line feed and carriage return as character references, so the value survives attribute-value
 * normalisation.
 */
export const escapeAttr: EscapeAttr = (text) => escape(text, ATTRIBUTE);

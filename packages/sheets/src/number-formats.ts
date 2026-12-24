/**
 * Whether a built-in number format shows a date or a time of day. ECMA-376 Part 1 lists the
 * built-in formats with the numFmt element: 27 to 36 and 50 to 58 are the date formats of East
 * Asian editions. 46, elapsed hours, is a duration and stays a number.
 */
export function isBuiltInDateFormat(id: number): boolean {
  return (
    (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || id === 45 || id === 47 || (id >= 50 && id <= 58)
  );
}

const DATE_LETTERS = 'ymdhsYMDHS';
const ELAPSED_TIME = /^[hms]+$/i;

/**
 * Whether a custom format code shows a date or a time of day: its first section, the one for
 * positive numbers, has a date letter outside quotes, escapes and brackets. An elapsed-time code
 * such as [h]:mm is a duration and stays a number.
 */
export function isDateFormat(code: string): boolean {
  let found = false;
  for (let at = 0; at < code.length; at++) {
    const char = code[at];
    if (char === ';') break;
    if (char === '"') {
      at = code.indexOf('"', at + 1);
      if (at < 0) break;
    } else if (char === '\\' || char === '_' || char === '*') {
      // The next character is shown as it is, sets a width, or fills the cell.
      at++;
    } else if (char === '[') {
      const close = code.indexOf(']', at + 1);
      if (close < 0) break;
      if (ELAPSED_TIME.test(code.slice(at + 1, close))) return false;
      at = close;
    } else if (DATE_LETTERS.includes(char)) {
      found = true;
    }
  }
  return found;
}

const ZERO = 0x30;
const NINE = 0x39;
const MINUS = 0x2d;
const PLUS = 0x2b;
const DOT = 0x2e;
const COMMA = 0x2c;
const COLON = 0x3a;
const SPACE = 0x20;
const UPPER_T = 0x54;

const POWERS_OF_TEN = [1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15];

/**
 * Reads a plain decimal such as "-2195.6" straight from the bytes, or returns undefined when the
 * value has any other shape and needs `parseNumberText`. A comma counts as the decimal mark: P6
 * writes numbers with the decimal symbol of the exporting database's currency settings.
 *
 * With at most 15 digits the digits as an integer and the power of ten are both exact doubles,
 * so their quotient is the correctly rounded value, the same one Number() gives.
 */
export function parsePlainNumber(bytes: Uint8Array, start: number, end: number): number | undefined {
  let i = start;
  const negative = bytes[i] === MINUS;
  if (negative || bytes[i] === PLUS) i++;
  let digits = 0;
  let decimals = -1;
  let mantissa = 0;
  for (; i < end; i++) {
    const c = bytes[i];
    if (c >= ZERO && c <= NINE) {
      mantissa = mantissa * 10 + (c - ZERO);
      digits++;
    } else if ((c === DOT || c === COMMA) && decimals < 0) {
      decimals = digits;
    } else {
      return undefined;
    }
  }
  if (digits === 0 || digits > 15) return undefined;
  const value = decimals < 0 ? mantissa : mantissa / POWERS_OF_TEN[digits - decimals];
  return negative && value !== 0 ? -value : value;
}

/** Reads a number in any shape a spreadsheet or a script might have written; undefined when it is not one. */
export function parseNumberText(text: string): number | undefined {
  let s = text.trim();
  if (s === '') return undefined;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // Both marks: the later one is the decimal mark and the other groups thousands.
    s = lastComma > lastDot ? s.replaceAll('.', '').replace(',', '.') : s.replaceAll(',', '');
  } else if (lastComma >= 0) {
    s = s.indexOf(',') === lastComma ? s.replace(',', '.') : s.replaceAll(',', '');
  }
  const value = Number(s);
  return Number.isFinite(value) ? value : undefined;
}

/** Reads an integer written with digits alone; undefined otherwise. */
export function parsePlainInteger(bytes: Uint8Array, start: number, end: number): number | undefined {
  let i = start;
  const negative = bytes[i] === MINUS;
  if (negative) i++;
  if (i === end || end - i > 15) return undefined;
  let value = 0;
  for (; i < end; i++) {
    const c = bytes[i];
    if (c < ZERO || c > NINE) return undefined;
    value = value * 10 + (c - ZERO);
  }
  return negative && value !== 0 ? -value : value;
}

function twoDigits(bytes: Uint8Array, at: number): number {
  const a = bytes[at] - ZERO;
  const b = bytes[at + 1] - ZERO;
  return a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : -1;
}

/**
 * Reads "yyyy-MM-dd", "yyyy-MM-dd HH:mm" or "yyyy-MM-dd HH:mm:ss" (P6 writes the middle one) as
 * the milliseconds of that wall-clock time taken as UTC; undefined when the bytes are not a date.
 */
export function parseDateTime(bytes: Uint8Array, start: number, end: number): number | undefined {
  const length = end - start;
  if (length !== 16 && length !== 10 && length !== 19) return undefined;
  if (bytes[start + 4] !== MINUS || bytes[start + 7] !== MINUS) return undefined;
  const century = twoDigits(bytes, start);
  const yearOfCentury = twoDigits(bytes, start + 2);
  const month = twoDigits(bytes, start + 5);
  const day = twoDigits(bytes, start + 8);
  if (century < 0 || yearOfCentury < 0 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const year = century * 100 + yearOfCentury;
  // Date.UTC reads years 0 to 99 as 1900 to 1999.
  if (year < 100) return undefined;

  let hour = 0;
  let minute = 0;
  let second = 0;
  if (length > 10) {
    const separator = bytes[start + 10];
    if ((separator !== SPACE && separator !== UPPER_T) || bytes[start + 13] !== COLON) return undefined;
    hour = twoDigits(bytes, start + 11);
    minute = twoDigits(bytes, start + 14);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return undefined;
    if (length === 19) {
      if (bytes[start + 16] !== COLON) return undefined;
      second = twoDigits(bytes, start + 17);
      if (second < 0 || second > 59) return undefined;
    }
  }
  const time = Date.UTC(year, month - 1, day, hour, minute, second);
  // The 31st of a 30-day month would otherwise roll over into the next one.
  if (day > 28 && new Date(time).getUTCDate() !== day) return undefined;
  return time;
}

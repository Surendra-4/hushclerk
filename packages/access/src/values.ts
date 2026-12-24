import { damaged } from './access-error';

/**
 * Fixed-size values, read at a file offset. Numbers come out as a spreadsheet can hold them: a
 * JavaScript number whenever its shortest decimal form is exactly the stored value, otherwise the
 * stored digits as a string. A value that cannot be what its type says throws, which the table
 * reader turns into an unreadable cell.
 */

const TWO_POW_32 = 0x1_0000_0000;
/** A double carries every decimal number of up to 15 significant digits without change; so does a spreadsheet cell. */
const MAX_EXACT_DIGITS = 15;
const MAX_EXACT = 1e15;
/** High halves below this keep a 64-bit integer under 2^53, where a double is still exact. */
const SAFE_HIGH = 0x20_0000;
/** Powers of ten that are exact doubles, so dividing by one rounds only once. */
const POWERS_OF_TEN = Array.from({ length: 23 }, (_, power) => 10 ** power);

const CURRENCY_SCALE = 4;
const SECONDS_PER_DAY = 86_400;
const MS_PER_DAY = 86_400_000;
/** Day number of 1970-01-01, counting from Access's day zero, 1899-12-30. */
const UNIX_EPOCH_DAY = 25_569;
/** Access accepts the years 100 to 9999. */
const FIRST_DAY = -657_434;
const LAST_DAY = 2_958_465;

/** A decimal number from its digits as one signed integer and the count of them that follow the point. */
function decimal(unscaled: bigint, scale: number): number | string {
  const negative = unscaled < 0n;
  const digits = (negative ? -unscaled : unscaled).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, '');
  const text = (negative ? '-' : '') + (fraction === '' ? whole : `${whole}.${fraction}`);
  const significant = (whole + fraction).replace(/^0+/, '').replace(/0+$/, '');
  if (significant === '') return 0;
  return significant.length <= MAX_EXACT_DIGITS ? Number(text) : text;
}

function int64(view: DataView, at: number, scale: number): number | string {
  const high = view.getInt32(at + 4, true);
  if (high > -SAFE_HIGH && high < SAFE_HIGH) {
    const value = high * TWO_POW_32 + view.getUint32(at, true);
    if (value > -MAX_EXACT && value < MAX_EXACT) return value / POWERS_OF_TEN[scale];
  }
  return decimal(view.getBigInt64(at, true), scale);
}

/** Currency: a 64-bit integer counting ten-thousandths. */
export function currency(view: DataView, at: number): number | string {
  return int64(view, at, CURRENCY_SCALE);
}

/** Large Number: a 64-bit integer. */
export function bigInteger(view: DataView, at: number): number | string {
  return int64(view, at, 0);
}

/**
 * Decimal: a sign byte, then a 128-bit magnitude as four little-endian 32-bit words with the
 * most significant word first.
 */
export function numeric(view: DataView, at: number, scale: number): number | string {
  const negative = (view.getUint8(at) & 0x80) !== 0;
  const words = [1, 5, 9, 13].map((offset) => view.getUint32(at + offset, true));
  if (words[0] === 0 && words[1] === 0 && words[2] < SAFE_HIGH && scale < POWERS_OF_TEN.length) {
    const value = words[2] * TWO_POW_32 + words[3];
    if (value === 0) return 0;
    if (value < MAX_EXACT) return (negative ? -value : value) / POWERS_OF_TEN[scale];
  }
  const unscaled = words.reduce((sum, word) => (sum << 32n) | BigInt(word), 0n);
  return decimal(negative ? -unscaled : unscaled, scale);
}

/**
 * The magnitude of a calculated Decimal, which is laid out differently from a stored one: little-
 * endian 64-bit pieces with the most significant first, preceded by a 32-bit piece when the
 * length is not a multiple of eight.
 */
export function calculatedNumeric(view: DataView, at: number, length: number, scale: number, negative: boolean): number | string {
  let unscaled = 0n;
  let piece = at;
  if (length % 8 !== 0) {
    unscaled = BigInt(view.getUint32(piece, true));
    piece += 4;
  }
  for (; piece < at + length; piece += 8) unscaled = (unscaled << 64n) | view.getBigUint64(piece, true);
  return decimal(negative ? -unscaled : unscaled, scale);
}

/**
 * Single: the shortest decimal that names the same 32-bit float, so a stored 0.1 reads 0.1 and
 * not 0.10000000149011612.
 */
export function single(view: DataView, at: number): number {
  const value = view.getFloat32(at, true);
  if (!Number.isFinite(value) || (Number.isInteger(value) && Math.abs(value) < 2 ** 24)) return value;
  for (let digits = 6; digits < 9; digits++) {
    const rounded = Number(value.toPrecision(digits));
    if (Math.fround(rounded) === value) return rounded;
  }
  return Number(value.toPrecision(9));
}

/**
 * Date/Time: a double counting days from 1899-12-30. The fraction is the time of day and always
 * counts forwards, even for a negative day: -1.25 is 06:00 on 1899-12-29. It is rounded to the
 * second, as Access shows it. Day zero is how Access stores a time that has no date, so that
 * becomes "HH:MM:SS". The Date's UTC fields hold the wall-clock time: Access stores no time zone.
 */
export function dateTime(view: DataView, at: number): Date | string {
  const value = view.getFloat64(at, true);
  if (!(value > FIRST_DAY - 1 && value < LAST_DAY + 1)) throw damaged('a date lies outside the years 100 to 9999');
  let day = Math.trunc(value);
  let seconds = Math.round((Math.abs(value) - Math.abs(day)) * SECONDS_PER_DAY);
  if (seconds === SECONDS_PER_DAY) {
    day += 1;
    seconds = 0;
  }
  if (day === 0) return clock(seconds);
  return new Date(((day - UNIX_EPOCH_DAY) * SECONDS_PER_DAY + seconds) * 1000);
}

function twoDigits(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function clock(seconds: number): string {
  return `${twoDigits(Math.floor(seconds / 3600))}:${twoDigits(Math.floor(seconds / 60) % 60)}:${twoDigits(seconds % 60)}`;
}

const EXTENDED_DAYS = 19;
const EXTENDED_SECONDS = 12;
const EXTENDED_FRACTION = 7;
/** Date/Time Extended counts from 0001-01-01, which Date.UTC cannot name: it takes years below 100 as 19xx. */
const YEAR_ONE = new Date(0).setUTCFullYear(1, 0, 1);
const AFTER_YEAR_9999 = Date.UTC(10_000, 0, 1);

function asciiNumber(bytes: Uint8Array, start: number, length: number): number {
  let value = 0;
  for (let at = start; at < start + length; at++) {
    const digit = bytes[at] - 0x30;
    if (digit < 0 || digit > 9) throw damaged('an extended date is not made of digits');
    value = value * 10 + digit;
  }
  return value;
}

/**
 * Date/Time Extended: 42 bytes of text, "days:seconds" then seven digits of a second, counting
 * from 0001-01-01. Kept as text because its 100-nanosecond steps do not fit a Date.
 */
export function dateTimeExtended(bytes: Uint8Array, at: number): string {
  const days = asciiNumber(bytes, at, EXTENDED_DAYS);
  const seconds = asciiNumber(bytes, at + EXTENDED_DAYS + 1, EXTENDED_SECONDS);
  const fraction = asciiNumber(bytes, at + EXTENDED_DAYS + 1 + EXTENDED_SECONDS, EXTENDED_FRACTION);
  const moment = new Date(YEAR_ONE + days * MS_PER_DAY + seconds * 1000);
  // A year past 9999 would be written with a sign and six digits; the type itself stops at 9999.
  if (!(moment.getTime() < AFTER_YEAR_9999)) throw damaged('an extended date lies beyond the year 9999');
  const iso = moment.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}.${String(fraction).padStart(EXTENDED_FRACTION, '0')}`;
}

const HEX = '0123456789ABCDEF';

function hex(bytes: Uint8Array, at: number): string {
  return HEX[bytes[at] >> 4] + HEX[bytes[at] & 0x0f];
}

/** The bytes of a GUID in the order they are written out, -1 standing for a dash. The first three groups are stored little-endian. */
const GUID_ORDER = [3, 2, 1, 0, -1, 5, 4, -1, 7, 6, -1, 8, 9, -1, 10, 11, 12, 13, 14, 15];

/** A GUID as Access shows it. */
export function guid(bytes: Uint8Array, at: number): string {
  let text = '{';
  for (const index of GUID_ORDER) text += index < 0 ? '-' : hex(bytes, at + index);
  return `${text}}`;
}

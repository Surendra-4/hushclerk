const NAME_START = 1;
const NAME_PART = 2;

const ascii = new Uint8Array(128);
for (let upper = 65; upper <= 90; upper++) {
  ascii[upper] = NAME_START | NAME_PART;
  ascii[upper + 32] = NAME_START | NAME_PART;
}
ascii[95] = NAME_START | NAME_PART;
ascii[58] = NAME_START | NAME_PART;
for (let digit = 48; digit <= 57; digit++) ascii[digit] = NAME_PART;
ascii[45] = NAME_PART;
ascii[46] = NAME_PART;

/**
 * NameStartChar of XML 1.0 (fifth edition) §2.3 outside ASCII, taken one UTF-16 code unit at a
 * time. Characters from U+10000 to U+EFFFF qualify, which in UTF-16 is a surrogate pair whose
 * first half is at most U+DB7F; the halves are accepted on their own.
 */
function startsNameBeyondAscii(unit: number): boolean {
  if (unit < 0x300) return unit >= 0xc0 && unit !== 0xd7 && unit !== 0xf7;
  if (unit < 0x2000) return unit >= 0x370 && unit !== 0x37e;
  if (unit < 0x3001) {
    return (
      unit === 0x200c || unit === 0x200d || (unit >= 0x2070 && unit <= 0x218f) || (unit >= 0x2c00 && unit <= 0x2fef)
    );
  }
  if (unit < 0xd800) return true;
  if (unit < 0xe000) return unit <= 0xdb7f || unit >= 0xdc00;
  return (unit >= 0xf900 && unit <= 0xfdcf) || (unit >= 0xfdf0 && unit <= 0xfffd);
}

/** Whether a UTF-16 code unit can start an XML name. */
export function isNameStart(unit: number): boolean {
  return unit < 128 ? (ascii[unit] & NAME_START) !== 0 : startsNameBeyondAscii(unit);
}

/** Whether a UTF-16 code unit can continue an XML name. */
export function isNameChar(unit: number): boolean {
  if (unit < 128) return (ascii[unit] & NAME_PART) !== 0;
  return (
    startsNameBeyondAscii(unit) ||
    unit === 0xb7 ||
    (unit >= 0x300 && unit <= 0x36f) ||
    unit === 0x203f ||
    unit === 0x2040
  );
}

/** XML white space: space, tab, line feed, carriage return. */
export function isSpace(unit: number): boolean {
  return unit === 32 || unit === 10 || unit === 13 || unit === 9;
}

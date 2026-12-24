import type { XerEncoding } from '../model/types';

/**
 * The encodings a file can be read with and the scripts they serve, for a screen to offer when
 * names look wrong; the likeliest come first.
 */
export const XER_ENCODINGS: readonly { encoding: XerEncoding; script: string }[] = [
  { encoding: 'windows-1252', script: 'Western European' },
  { encoding: 'utf-8', script: 'Unicode' },
  { encoding: 'windows-1250', script: 'Central European' },
  { encoding: 'windows-1251', script: 'Cyrillic' },
  { encoding: 'windows-1256', script: 'Arabic' },
  { encoding: 'windows-1253', script: 'Greek' },
  { encoding: 'windows-1254', script: 'Turkish' },
  { encoding: 'windows-1255', script: 'Hebrew' },
  { encoding: 'windows-1257', script: 'Baltic' },
  { encoding: 'windows-1258', script: 'Vietnamese' },
  { encoding: 'windows-874', script: 'Thai' },
  { encoding: 'gbk', script: 'Chinese, simplified' },
  { encoding: 'big5', script: 'Chinese, traditional' },
  { encoding: 'shift_jis', script: 'Japanese' },
  { encoding: 'euc-kr', script: 'Korean' },
];

export interface EncodingChoice {
  encoding: XerEncoding;
  /** Index of the first byte after a byte-order mark. */
  start: number;
}

/**
 * P6 writes the Windows code page of the exporting machine and does not say which, so a file is
 * UTF-8 only when it proves it: a byte-order mark, or multi-byte sequences that are all well
 * formed. Code-page text practically never passes that test, because an accented letter there is
 * a lone high byte followed by ASCII.
 */
export function chooseEncoding(bytes: Uint8Array, requested: XerEncoding | undefined): EncodingChoice {
  const hasMark = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const start = hasMark ? 3 : 0;
  if (requested !== undefined) return { encoding: requested, start };
  return { encoding: hasMark || isMultiByteUtf8(bytes, start) ? 'utf-8' : 'windows-1252', start };
}

/** True when the bytes hold at least one non-ASCII character and every one of them is valid UTF-8. */
function isMultiByteUtf8(bytes: Uint8Array, start: number): boolean {
  const end = bytes.length;
  let sequences = 0;
  let i = start;
  while (i < end) {
    const lead = bytes[i];
    if (lead < 0x80) {
      i++;
      continue;
    }
    // The second byte's range is narrower after some leads: that is what excludes overlong
    // forms, surrogates and code points past U+10FFFF (Unicode 15, table 3-7).
    let length: number;
    let low = 0x80;
    let high = 0xbf;
    if (lead >= 0xc2 && lead <= 0xdf) {
      length = 2;
    } else if (lead >= 0xe0 && lead <= 0xef) {
      length = 3;
      if (lead === 0xe0) low = 0xa0;
      else if (lead === 0xed) high = 0x9f;
    } else if (lead >= 0xf0 && lead <= 0xf4) {
      length = 4;
      if (lead === 0xf0) low = 0x90;
      else if (lead === 0xf4) high = 0x8f;
    } else {
      return false;
    }
    // A sequence cut off by the end of a truncated file says nothing against UTF-8.
    if (i + length > end) break;
    const second = bytes[i + 1];
    if (second < low || second > high) return false;
    for (let k = 2; k < length; k++) {
      if ((bytes[i + k] & 0xc0) !== 0x80) return false;
    }
    sequences++;
    i += length;
  }
  return sequences > 0;
}

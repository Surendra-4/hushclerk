/** Decodes the bytes of a text value, a name or a memo: `bytes[start, end)`. */
export type TextDecoding = (bytes: Uint8Array, start: number, end: number) => string;

/** Windows code pages Access 97 wrote text in, by the name a TextDecoder knows them under. */
const CODE_PAGE_LABELS: Readonly<Record<number, string>> = {
  874: 'windows-874',
  932: 'shift_jis',
  936: 'gbk',
  949: 'euc-kr',
  950: 'big5',
  1250: 'windows-1250',
  1251: 'windows-1251',
  1252: 'windows-1252',
  1253: 'windows-1253',
  1254: 'windows-1254',
  1255: 'windows-1255',
  1256: 'windows-1256',
  1257: 'windows-1257',
  1258: 'windows-1258',
};

export const DEFAULT_CODE_PAGE = 1252;

export function isKnownCodePage(codePage: number): boolean {
  return codePage in CODE_PAGE_LABELS;
}

/**
 * Most values are a few characters long, and for those a decoder call costs more than building
 * the string by hand. Beyond this many characters the decoder wins.
 */
const SHORT = 64;
const utf16 = new TextDecoder('utf-16le');

/** Each byte as the character of the same number (ISO 8859-1), eight to a call: the fastest way V8 offers. */
function fromBytes(b: Uint8Array, start: number, end: number): string {
  let text = '';
  let at = start;
  for (; at + 8 <= end; at += 8) {
    text += String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3], b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
  }
  for (; at < end; at++) text += String.fromCharCode(b[at]);
  return text;
}

/**
 * Text of an Access 97 file, in the Windows code page of the machine that wrote it. An unknown
 * code page is read as Western European, the commonest.
 */
export function codePageText(codePage: number): TextDecoding {
  const decoder = new TextDecoder(CODE_PAGE_LABELS[codePage] ?? CODE_PAGE_LABELS[DEFAULT_CODE_PAGE]);
  return (bytes, start, end) => {
    if (end - start <= SHORT) {
      let at = start;
      while (at < end && bytes[at] < 0x80) at++;
      if (at === end) return fromBytes(bytes, start, end);
    }
    return decoder.decode(bytes.subarray(start, end));
  };
}

function fromUtf16(b: Uint8Array, start: number, end: number): string {
  const last = start + ((end - start) & ~1);
  if (last - start > SHORT * 2) return utf16.decode(b.subarray(start, last));
  let text = '';
  let at = start;
  for (; at + 8 <= last; at += 8) {
    text += String.fromCharCode(
      b[at] | (b[at + 1] << 8),
      b[at + 2] | (b[at + 3] << 8),
      b[at + 4] | (b[at + 5] << 8),
      b[at + 6] | (b[at + 7] << 8),
    );
  }
  for (; at < last; at += 2) text += String.fromCharCode(b[at] | (b[at + 1] << 8));
  return text;
}

/**
 * Text of Access 2000 and later: UTF-16LE, unless it starts with FF FE. Such "compressed" text
 * stores one byte per character, and a zero byte switches to two bytes per character and back,
 * so a mostly Latin string with a few other letters stays short.
 */
export const jet4Text: TextDecoding = (bytes, start, end) => {
  if (end - start < 2 || bytes[start] !== 0xff || bytes[start + 1] !== 0xfe) {
    return fromUtf16(bytes, start, end);
  }
  let at = start + 2;
  while (at < end && bytes[at] !== 0) at++;
  if (at === end) return fromBytes(bytes, start + 2, end);

  let text = fromBytes(bytes, start + 2, at);
  let oneByte = true;
  while (at < end) {
    if (bytes[at] === 0) {
      oneByte = !oneByte;
      at++;
    } else if (oneByte) {
      text += String.fromCharCode(bytes[at++]);
    } else if (end - at >= 2) {
      text += String.fromCharCode(bytes[at] | (bytes[at + 1] << 8));
      at += 2;
    } else {
      break;
    }
  }
  return text;
};

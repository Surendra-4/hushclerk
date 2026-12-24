const utf8 = new TextEncoder();

/**
 * RFC 2047 section 5 (3): the characters a Q-encoded word may carry as themselves inside a display
 * name. Using the same set everywhere keeps one encoder valid for every header.
 */
const Q_LITERAL = /^[A-Za-z0-9!*+\-/]$/;

/** The characters around the payload: "=?UTF-8?Q?" and "?=". */
const WORD_OVERHEAD = 12;

/** RFC 2047 section 2: an encoded word is at most 75 characters long. */
const MAX_ENCODED_WORD = 75;

/** Room always granted, so that any single character fits a word whatever the caller asks for. */
const MIN_ROOM = WORD_OVERHEAD + 12;

function qEncode(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) {
    const char = String.fromCharCode(byte);
    if (byte === 0x20) out += '_';
    else if (byte < 0x80 && Q_LITERAL.test(char)) out += char;
    else out += `=${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

function base64Length(byteCount: number): number {
  return Math.ceil(byteCount / 3) * 4;
}

/**
 * `text` as RFC 2047 encoded words in UTF-8, each at most `room` characters long and holding
 * whole characters only, as section 5 requires. Q or B encoding, whichever is shorter. Readers
 * drop the white space between adjacent encoded words, so the words can be folded freely.
 */
export function encodedWords(text: string, room: number = MAX_ENCODED_WORD): string[] {
  const limit = Math.min(Math.max(room, MIN_ROOM), MAX_ENCODED_WORD) - WORD_OVERHEAD;
  const chars = Array.from(text, (char) => {
    const bytes = utf8.encode(char);
    return { bytes, q: qEncode(bytes) };
  });
  const qLength = chars.reduce((sum, char) => sum + char.q.length, 0);
  const byteLength = chars.reduce((sum, char) => sum + char.bytes.length, 0);
  const words: string[] = [];

  if (qLength <= base64Length(byteLength)) {
    let payload = '';
    for (const { q } of chars) {
      if (payload !== '' && payload.length + q.length > limit) {
        words.push(`=?UTF-8?Q?${payload}?=`);
        payload = '';
      }
      payload += q;
    }
    if (payload !== '') words.push(`=?UTF-8?Q?${payload}?=`);
    return words;
  }

  let pending: number[] = [];
  const flush = (): void => {
    words.push(`=?UTF-8?B?${btoa(String.fromCharCode(...pending))}?=`);
    pending = [];
  };
  for (const { bytes } of chars) {
    if (pending.length > 0 && base64Length(pending.length + bytes.length) > limit) flush();
    pending.push(...bytes);
  }
  if (pending.length > 0) flush();
  return words;
}

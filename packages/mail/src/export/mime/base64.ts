const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const CODES = Uint8Array.from(ALPHABET, (char) => char.charCodeAt(0));
const PAD = 0x3d;
const CR = 0x0d;
const LF = 0x0a;

/** 57 bytes encode to the 76 characters RFC 2045 allows on a line. */
const LINE_BYTES = 57;
const LINE_CHARS = 76;

/** Bytes read from a Blob at a time: a whole number of lines, so the encoded chunks join without a seam. */
const CHUNK_BYTES = LINE_BYTES * 16384;

/** Base64 of `bytes` as ASCII, in CRLF-terminated lines of at most 76 characters. Nothing for no bytes. */
export function base64Lines(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const fullLines = Math.floor(bytes.length / LINE_BYTES);
  const rest = bytes.length - fullLines * LINE_BYTES;
  const out = new Uint8Array(fullLines * (LINE_CHARS + 2) + (rest > 0 ? Math.ceil(rest / 3) * 4 + 2 : 0));
  let i = 0;
  let o = 0;
  while (i < bytes.length) {
    const lineEnd = Math.min(i + LINE_BYTES, bytes.length);
    for (; i + 2 < lineEnd; i += 3) {
      const group = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out[o++] = CODES[group >>> 18];
      out[o++] = CODES[(group >>> 12) & 63];
      out[o++] = CODES[(group >>> 6) & 63];
      out[o++] = CODES[group & 63];
    }
    if (i < lineEnd) {
      const single = lineEnd - i === 1;
      const group = (bytes[i] << 16) | (single ? 0 : bytes[i + 1] << 8);
      out[o++] = CODES[group >>> 18];
      out[o++] = CODES[(group >>> 12) & 63];
      out[o++] = single ? PAD : CODES[(group >>> 6) & 63];
      out[o++] = PAD;
      i = lineEnd;
    }
    out[o++] = CR;
    out[o++] = LF;
  }
  return out;
}

/**
 * Base64 of a Blob, read and encoded a chunk at a time. Each encoded chunk is handed to a Blob at
 * once, so script memory holds one chunk however large the source is.
 */
export async function base64Blob(source: Blob): Promise<Blob> {
  const parts: Blob[] = [];
  for (let at = 0; at < source.size; at += CHUNK_BYTES) {
    const chunk = new Uint8Array(await source.slice(at, at + CHUNK_BYTES).arrayBuffer());
    parts.push(new Blob([base64Lines(chunk)]));
  }
  return new Blob(parts);
}

/** Standard base64 with padding, the form key material is exchanged in. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Decodes standard base64, ignoring spaces and line breaks. Returns undefined if it cannot. */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> | undefined {
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return undefined;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Unpadded base64url (RFC 4648 §5), which needs no escaping in mail, URLs or file names. */
export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Decodes exactly what `toBase64Url` produces. Returns undefined for anything else. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | undefined {
  const bytes = fromBase64(text.replaceAll('-', '+').replaceAll('_', '/'));
  // atob forgives padding, spaces and stray bits in the last character ("QQ" and "QR" both give
  // "A"), and the line above lets "+" and "/" through. Text that encodes back to itself has none
  // of these, which leaves every byte string with a single accepted spelling.
  return bytes !== undefined && toBase64Url(bytes) === text ? bytes : undefined;
}

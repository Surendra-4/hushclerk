import { AccessError } from './access-error';
import { agileDecoder } from './agile-encryption';
import { cryptoApiDecoder } from './cryptoapi-encryption';
import type { Bytes } from './crypto-helpers';
import type { DatabaseHeader } from './header';
import { pageKey, type PageDecoder } from './page-key';
import { rc4 } from './rc4';

const PROGRESS_EVERY = 256;
/** Office keeps passwords of at most this many characters. */
const MAX_PASSWORD_LENGTH = 255;

/** An "encoded" .mdb: each page is RC4 under its page key. No password is involved. */
function jetDecoder({ encodingKey, format }: DatabaseHeader): PageDecoder {
  const { pageSize } = format;
  return (bytes, onProgress) => {
    for (let page = 1, start = pageSize; start + pageSize <= bytes.length; page++, start += pageSize) {
      rc4(pageKey(encodingKey, page), bytes, start, start + pageSize);
      if (page % PROGRESS_EVERY === 0) onProgress(start + pageSize);
    }
    return Promise.resolve();
  };
}

function passwordBytes(password: string): Bytes {
  const text = password.slice(0, MAX_PASSWORD_LENGTH);
  const bytes = new Uint8Array(text.length * 2);
  for (let at = 0; at < text.length; at++) {
    const unit = text.charCodeAt(at);
    bytes[at * 2] = unit & 0xff;
    bytes[at * 2 + 1] = unit >> 8;
  }
  return bytes;
}

/**
 * How to decode the file's pages, or undefined when they are stored as they are. For an
 * encrypted .accdb this checks the password, which takes a second or two by design of the
 * format. Throws AccessError 'password-required', 'wrong-password' or 'unsupported-encryption'.
 */
export async function pageDecoder(header: DatabaseHeader, password: string | undefined): Promise<PageDecoder | undefined> {
  if (header.encodingKey.every((byte) => byte === 0)) return undefined;
  if (header.encryptionInfo === undefined) return jetDecoder(header);
  if (password === undefined) {
    throw new AccessError('password-required', 'This database is encrypted. Enter its password to open it.');
  }

  const info = header.encryptionInfo;
  const view = new DataView(info.buffer, info.byteOffset, info.byteLength);
  try {
    const major = view.getUint16(0, true);
    const minor = view.getUint16(2, true);
    const secret = passwordBytes(password);
    // MS-OFFCRYPTO names its schemes by version: 4.4 is "agile"; 2.2, 3.2 and 4.2 are the CryptoAPI family.
    if (major === 4 && minor === 4) return await agileDecoder(info, header, secret);
    if (minor === 2 && major >= 2 && major <= 4) return await cryptoApiDecoder(info, header, secret);
    throw new AccessError(
      'unsupported-encryption',
      `This database is encrypted with a method this tool cannot open (scheme ${major}.${minor}).`,
    );
  } catch (error) {
    if (error instanceof AccessError) throw error;
    // Settings that are cut short or are not the XML, base64 or block sizes they should be.
    throw new AccessError('damaged', 'The database is damaged: its encryption settings cannot be read.', { cause: error });
  }
}

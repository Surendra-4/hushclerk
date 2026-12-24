import { aesCbcEncrypt } from '../crypto/aes';
import { randomBytes } from '../crypto/random';
import type { PdfDict } from '../pdf/objects';

export interface PdfVersion {
  major: number;
  minor: number;
}

/** One encryption scheme with its keys: what a document needs in order to be written encrypted. */
export interface SecurityHandler {
  /** The /Encrypt dictionary, from which a reader checks a password and derives the key. */
  dictionary: PdfDict;
  /** The lowest PDF version whose specification describes the scheme. */
  version: PdfVersion;
  /** The Adobe extension to PDF 1.7 that a file older than PDF 2.0 has to declare, if any. */
  extensionLevel?: number;
  /** Size of the ciphertext for `length` bytes of string or stream content. */
  encryptedLength(length: number): number;
  /** Encrypts content of the indirect object `number generation` into `output`, starting at `offset`. */
  encrypt(data: Uint8Array, number: number, generation: number, output: Uint8Array, offset: number): void;
}

/** Both AES crypt filters store a random IV, then CBC ciphertext padded to whole blocks. */
export const aesContentLength = (length: number): number => 32 + length - (length % 16);

/** AESV2 and AESV3 content encryption (ISO 32000-2 7.6.3.1): CBC with a fresh IV and PKCS #5 padding. */
export function encryptAesContent(schedule: Uint32Array, data: Uint8Array, output: Uint8Array, offset: number): void {
  const whole = data.length - (data.length % 16);
  output.set(randomBytes(16), offset);
  aesCbcEncrypt(schedule, output.subarray(offset, offset + 16), data.subarray(0, whole), output, offset + 16);
  const last = new Uint8Array(16).fill(16 - (data.length - whole));
  last.set(data.subarray(whole));
  // The block before the last one, or the IV when there is none, sits 16 bytes before where the last goes.
  aesCbcEncrypt(schedule, output.subarray(offset + whole, offset + whole + 16), last, output, offset + whole + 16);
}

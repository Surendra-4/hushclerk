import { AccessError } from './access-error';
import type { Hash } from './sha';

/** Bytes that can be handed to Web Crypto or a Blob, neither of which takes a view of shared memory. */
export type Bytes = Uint8Array<ArrayBuffer>;

const AES_BLOCK = 16;

export function concat(...parts: readonly Uint8Array[]): Bytes {
  const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

/** `bytes` cut or padded to `length`. */
export function fitted(bytes: Uint8Array, length: number, pad = 0): Bytes {
  const result = new Uint8Array(length).fill(pad);
  result.set(bytes.subarray(0, length));
  return result;
}

/** Whether `a` starts with all of `b`. */
export function startsWith(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length < b.length) return false;
  for (let at = 0; at < b.length; at++) if (a[at] !== b[at]) return false;
  return true;
}

export function uint32(value: number): Bytes {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}

/**
 * Office stretches a password by hashing (counter, previous hash) again and again. This runs
 * `rounds` of it, starting from `hash`.
 */
export function iterated(algorithm: Hash, hash: Uint8Array, rounds: number): Uint8Array {
  const input = new Uint8Array(4 + hash.length);
  const counter = new DataView(input.buffer);
  let current = hash;
  for (let round = 0; round < rounds; round++) {
    counter.setUint32(0, round, true);
    input.set(current, 4);
    current = algorithm(input);
  }
  return current;
}

/** An AES key for `decryptCbc` and `decryptEcb`. Throws 'unsupported-encryption' where the page has no Web Crypto. */
export function aesKey(raw: Bytes): Promise<CryptoKey> {
  // Browsers give Web Crypto only to pages served over https (or from localhost).
  if (typeof crypto === 'undefined' || crypto.subtle === undefined) {
    throw new AccessError(
      'unsupported-encryption',
      'This database is AES-encrypted, which a browser only lets a page served over https decrypt.',
    );
  }
  return crypto.subtle.importKey('raw', raw, 'AES-CBC', false, ['encrypt', 'decrypt']);
}

/**
 * AES-CBC decryption of whole blocks, with no padding to remove. Web Crypto insists on PKCS#7
 * padding, so a block is appended that decrypts to exactly that: the encryption of an empty
 * message, chained from the last block of the data.
 */
export async function decryptCbc(key: CryptoKey, iv: Bytes, data: Bytes): Promise<Bytes> {
  if (data.length === 0 || data.length % AES_BLOCK !== 0) {
    throw new RangeError('AES data must be a whole number of blocks');
  }
  const lastBlock = data.slice(data.length - AES_BLOCK);
  const padding = await crypto.subtle.encrypt({ name: 'AES-CBC', iv: lastBlock }, key, new Uint8Array(0));
  const padded = concat(data, new Uint8Array(padding));
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, padded));
}

/**
 * AES-ECB decryption, which Web Crypto lacks. Decrypting as CBC with a zero vector gives each
 * block XORed with the ciphertext block before it; XORing those back leaves the plain blocks.
 */
export async function decryptEcb(key: CryptoKey, data: Bytes): Promise<Bytes> {
  const plain = await decryptCbc(key, new Uint8Array(AES_BLOCK), data);
  for (let at = AES_BLOCK; at < plain.length; at++) plain[at] ^= data[at - AES_BLOCK];
  return plain;
}

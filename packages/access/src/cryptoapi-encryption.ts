import { AccessError } from './access-error';
import { aesKey, concat, decryptEcb, fitted, iterated, startsWith, uint32, type Bytes } from './crypto-helpers';
import type { DatabaseHeader } from './header';
import { pageKey, type PageDecoder } from './page-key';
import { rc4 } from './rc4';
import { sha1 } from './sha';

/**
 * The CryptoAPI family of Office encryption, as Access 2007 wrote it (MS-OFFCRYPTO 2.3.2 to
 * 2.3.5): an EncryptionHeader naming the cipher, an EncryptionVerifier to test a password
 * against, SHA-1 throughout, and a different key for every page. The cipher is RC4 by default,
 * or AES in ECB mode when a stronger provider was chosen.
 */

const FLAG_CRYPTO_API = 0x04;
const FLAG_EXTERNAL = 0x10;
const FLAG_AES = 0x20;
const ALGORITHM_RC4 = 0x6801;
const ALGORITHM_AES_128 = 0x660e;
const ALGORITHM_AES_192 = 0x660f;
const ALGORITHM_AES_256 = 0x6610;
const HASH_SHA1 = 0x8004;
const AES_KEY_BITS: Readonly<Record<number, number>> = {
  [ALGORITHM_AES_128]: 128,
  [ALGORITHM_AES_192]: 192,
  [ALGORITHM_AES_256]: 256,
};

const HEADER_OFFSET = 12;
/** In the header: flags, size, cipher, hash, key size, provider type, two reserved fields, then the provider's name. */
const HEADER_CIPHER = 8;
const HEADER_HASH = 12;
const HEADER_KEY_BITS = 16;
const HEADER_PROVIDER_NAME = 32;
const SALT_LENGTH = 16;
const VERIFIER_LENGTH = 16;
const RC4_VERIFIER_HASH_LENGTH = 20;
const AES_VERIFIER_HASH_LENGTH = 32;
/** Rounds of hashing in ECMA-376 "standard" encryption. */
const STANDARD_SPIN_COUNT = 50_000;
/** RC4 keys of 40 bits are used as 128-bit keys with the rest zero (MS-OFFCRYPTO 2.3.5.2). */
const SHORT_RC4_KEY_BITS = 40;
const PROGRESS_EVERY = 256;
const AES_BATCH = 32;

function unsupported(detail: string): AccessError {
  return new AccessError('unsupported-encryption', `This database is encrypted with a method this tool cannot open (${detail}).`);
}

function wrongPassword(): AccessError {
  return new AccessError('wrong-password', 'That password does not open this database.');
}

interface Settings {
  aes: boolean;
  keyBits: number;
  /** The settings say "standard" AES, which stretches the password; AES without that flag does not. */
  stretched: boolean;
  salt: Bytes;
  /** The verifier and its hash, both encrypted. */
  verifier: Bytes;
  verifierHash: Bytes;
  verifierHashLength: number;
}

function readSettings(info: Uint8Array): Settings {
  const view = new DataView(info.buffer, info.byteOffset, info.byteLength);
  const flags = view.getUint32(4, true);
  const headerLength = view.getUint32(8, true);
  const cipher = view.getUint32(HEADER_OFFSET + HEADER_CIPHER, true);
  const hash = view.getUint32(HEADER_OFFSET + HEADER_HASH, true);
  if ((flags & FLAG_CRYPTO_API) === 0 || (flags & FLAG_EXTERNAL) !== 0) throw unsupported('an external provider');
  if (hash !== 0 && hash !== HASH_SHA1) throw unsupported(`hash 0x${hash.toString(16)}`);

  const aes = cipher in AES_KEY_BITS || (cipher === 0 && (flags & FLAG_AES) !== 0);
  if (!aes && ((cipher !== 0 && cipher !== ALGORITHM_RC4) || (flags & FLAG_AES) !== 0)) {
    throw unsupported(`cipher 0x${cipher.toString(16)}`);
  }

  let keyBits = view.getUint32(HEADER_OFFSET + HEADER_KEY_BITS, true);
  if (keyBits === 0) {
    // The provider's default: 40 bits for the "Base" provider or none named, 128 otherwise.
    const nameBytes = info.subarray(HEADER_OFFSET + HEADER_PROVIDER_NAME, HEADER_OFFSET + headerLength);
    const provider = new TextDecoder('utf-16le').decode(nameBytes).replace(/\0.*$/, '').trim().toLowerCase();
    keyBits = aes ? (AES_KEY_BITS[cipher] ?? 128) : provider === '' || provider.includes(' base ') ? SHORT_RC4_KEY_BITS : 128;
  }
  if (keyBits % 8 !== 0 || keyBits < SHORT_RC4_KEY_BITS || keyBits > 512 || (aes && ![128, 192, 256].includes(keyBits))) {
    throw unsupported(`a key of ${keyBits} bits`);
  }

  const verifierAt = HEADER_OFFSET + headerLength;
  if (view.getUint32(verifierAt, true) !== SALT_LENGTH) throw unsupported('an unusual salt');
  const saltAt = verifierAt + 4;
  const hashLengthAt = saltAt + SALT_LENGTH + VERIFIER_LENGTH;
  const storedHashLength = aes ? AES_VERIFIER_HASH_LENGTH : RC4_VERIFIER_HASH_LENGTH;
  return {
    aes,
    keyBits,
    stretched: (flags & FLAG_AES) !== 0,
    salt: info.slice(saltAt, saltAt + SALT_LENGTH),
    verifier: info.slice(saltAt + SALT_LENGTH, hashLengthAt),
    verifierHash: info.slice(hashLengthAt + 4, hashLengthAt + 4 + storedHashLength),
    verifierHashLength: Math.min(view.getUint32(hashLengthAt, true), RC4_VERIFIER_HASH_LENGTH),
  };
}

/** Checks the password against a database encrypted the Access 2007 way and returns the decoder for its pages. */
export async function cryptoApiDecoder(info: Uint8Array, header: DatabaseHeader, password: Bytes): Promise<PageDecoder> {
  const settings = readSettings(info);
  const base = sha1(concat(settings.salt, password));
  return settings.aes ? aesDecoder(settings, header, base) : rc4Decoder(settings, header, base);
}

function rc4Decoder(settings: Settings, { encodingKey, format }: DatabaseHeader, base: Uint8Array): PageDecoder {
  const keyFor = (block: Uint8Array): Uint8Array => {
    const key = sha1(concat(base, block)).subarray(0, settings.keyBits / 8);
    return settings.keyBits === SHORT_RC4_KEY_BITS ? fitted(key, 16) : key;
  };

  // One keystream runs across the verifier and then its hash.
  const check = concat(settings.verifier, settings.verifierHash);
  rc4(keyFor(uint32(0)), check, 0, check.length);
  const expected = check.subarray(VERIFIER_LENGTH, VERIFIER_LENGTH + settings.verifierHashLength);
  if (!startsWith(sha1(check.subarray(0, VERIFIER_LENGTH)), expected)) throw wrongPassword();

  const { pageSize } = format;
  return (bytes, onProgress) => {
    for (let page = 1, start = pageSize; start + pageSize <= bytes.length; page++, start += pageSize) {
      rc4(keyFor(pageKey(encodingKey, page)), bytes, start, start + pageSize);
      if (page % PROGRESS_EVERY === 0) onProgress(start + pageSize);
    }
    return Promise.resolve();
  };
}

async function aesDecoder(settings: Settings, { encodingKey, format }: DatabaseHeader, base: Uint8Array): Promise<PageDecoder> {
  const stretched = iterated(sha1, base, settings.stretched ? STANDARD_SPIN_COUNT : 0);
  // MS-OFFCRYPTO 2.3.4.7: the key is cut from the hashes of two 64-byte pads XORed with the block's hash.
  const keyFor = (block: Uint8Array): Promise<CryptoKey> => {
    const final = sha1(concat(stretched, block));
    const half = (pad: number): Uint8Array => {
      const padded = new Uint8Array(64).fill(pad);
      final.forEach((byte, at) => (padded[at] ^= byte));
      return sha1(padded);
    };
    return aesKey(fitted(concat(half(0x36), half(0x5c)), settings.keyBits / 8));
  };

  const key = await keyFor(uint32(0));
  const verifier = await decryptEcb(key, settings.verifier);
  const verifierHash = await decryptEcb(key, settings.verifierHash);
  if (!startsWith(sha1(verifier), verifierHash.subarray(0, settings.verifierHashLength))) throw wrongPassword();

  const { pageSize } = format;
  return async (bytes, onProgress) => {
    const pageCount = Math.floor(bytes.length / pageSize);
    for (let first = 1; first < pageCount; first += AES_BATCH) {
      const count = Math.min(AES_BATCH, pageCount - first);
      const pages = await Promise.all(
        Array.from({ length: count }, async (_, index) => {
          const start = (first + index) * pageSize;
          return decryptEcb(await keyFor(pageKey(encodingKey, first + index)), bytes.subarray(start, start + pageSize));
        }),
      );
      pages.forEach((plain, index) => bytes.set(plain, (first + index) * pageSize));
      onProgress((first + count) * pageSize);
    }
  };
}

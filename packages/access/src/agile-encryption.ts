import { parseXml, type XmlNode } from '@odt/xml';
import { AccessError } from './access-error';
import { aesKey, concat, decryptCbc, fitted, iterated, startsWith, type Bytes } from './crypto-helpers';
import type { DatabaseHeader } from './header';
import { pageKey, type PageDecoder } from './page-key';
import { sha1, sha256, sha384, sha512, type Hash } from './sha';

/**
 * "Agile" encryption (MS-OFFCRYPTO 2.3.4.10), what Access 2010 and later use: the settings are a
 * small XML document, the password is stretched by many rounds of hashing into keys that unlock
 * the real key, and each page is AES-CBC under that key with a vector hashed from its page key.
 */

const XML_OFFSET = 8;
const HASHES: Readonly<Record<string, Hash>> = { SHA1: sha1, SHA256: sha256, SHA384: sha384, SHA512: sha512 };
/** The specification's ceiling; Access itself writes 100,000. */
const MAX_SPIN_COUNT = 10_000_000;
/** Constants that turn the stretched password into three different keys (MS-OFFCRYPTO 2.3.4.13). */
const VERIFIER_INPUT_BLOCK = Uint8Array.of(0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79);
const VERIFIER_HASH_BLOCK = Uint8Array.of(0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e);
const KEY_VALUE_BLOCK = Uint8Array.of(0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6);
/** Short hashes and vectors are padded to length with this byte (MS-OFFCRYPTO 2.3.4.11). */
const PAD = 0x36;
const AES_BLOCK = 16;
/** Pages decrypted in one call. */
const BATCH = 256;

function unsupported(detail: string): AccessError {
  return new AccessError('unsupported-encryption', `This database is encrypted with a method this tool cannot open (${detail}).`);
}

function child(node: XmlNode, local: string): XmlNode {
  const found = node.children.find((candidate) => candidate.local === local);
  if (found === undefined) throw unsupported(`no ${local} in its settings`);
  return found;
}

function base64(text: string | undefined): Bytes {
  const binary = atob(text ?? '');
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

interface CipherSettings {
  salt: Bytes;
  blockSize: number;
  keyBytes: number;
  hash: Hash;
}

function cipherSettings({ attrs }: XmlNode): CipherSettings {
  const hash = HASHES[attrs.hashAlgorithm ?? ''];
  if (attrs.cipherAlgorithm !== 'AES' || attrs.cipherChaining !== 'ChainingModeCBC' || hash === undefined) {
    throw unsupported(`${attrs.cipherAlgorithm} ${attrs.cipherChaining} with ${attrs.hashAlgorithm}`);
  }
  const keyBits = Number(attrs.keyBits);
  if (Number(attrs.blockSize) !== AES_BLOCK || ![128, 192, 256].includes(keyBits)) {
    throw unsupported(`${keyBits}-bit keys in blocks of ${attrs.blockSize}`);
  }
  return { salt: base64(attrs.saltValue), blockSize: AES_BLOCK, keyBytes: keyBits / 8, hash };
}

/** Checks the password against an agile-encrypted database and returns the decoder for its pages. */
export async function agileDecoder(info: Uint8Array, header: DatabaseHeader, password: Bytes): Promise<PageDecoder> {
  const xml = new TextDecoder().decode(info.subarray(XML_OFFSET)).replace(/\0+$/, '');
  const root = parseXml(xml);
  const data = cipherSettings(child(root, 'keyData'));
  const encryptedKey = child(child(child(root, 'keyEncryptors'), 'keyEncryptor'), 'encryptedKey');
  const lock = cipherSettings(encryptedKey);
  const spinCount = Number(encryptedKey.attrs.spinCount);
  if (!Number.isInteger(spinCount) || spinCount < 0 || spinCount > MAX_SPIN_COUNT) {
    throw unsupported(`a spin count of ${encryptedKey.attrs.spinCount}`);
  }

  const stretched = iterated(lock.hash, lock.hash(concat(lock.salt, password)), spinCount);
  const vector = fitted(lock.salt, lock.blockSize, PAD);
  const unlock = async (block: Uint8Array, encrypted: string | undefined): Promise<Bytes> => {
    const key = fitted(lock.hash(concat(stretched, block)), lock.keyBytes, PAD);
    return decryptCbc(await aesKey(key), vector, base64(encrypted));
  };

  const verifier = await unlock(VERIFIER_INPUT_BLOCK, encryptedKey.attrs.encryptedVerifierHashInput);
  const verifierHash = await unlock(VERIFIER_HASH_BLOCK, encryptedKey.attrs.encryptedVerifierHashValue);
  if (!startsWith(verifierHash, lock.hash(verifier))) {
    throw new AccessError('wrong-password', 'That password does not open this database.');
  }
  const keyValue = await unlock(KEY_VALUE_BLOCK, encryptedKey.attrs.encryptedKeyValue);
  const key = await aesKey(keyValue.slice(0, data.keyBytes));

  const { pageSize } = header.format;
  const pageVector = (page: number): Bytes =>
    fitted(data.hash(concat(data.salt, pageKey(header.encodingKey, page))), data.blockSize, PAD);

  return async (bytes, onProgress) => {
    const pageCount = Math.floor(bytes.length / pageSize);
    for (let first = 1; first < pageCount; first += BATCH) {
      const count = Math.min(BATCH, pageCount - first);
      const vectors = Array.from({ length: count }, (_, index) => pageVector(first + index));
      const start = first * pageSize;
      // One CBC pass over the whole batch decrypts every block correctly except the first of each
      // later page, which got chained from the page before it instead of from its own vector.
      const plain = await decryptCbc(key, vectors[0], bytes.subarray(start, start + count * pageSize));
      for (let index = 1; index < count; index++) {
        const at = index * pageSize;
        for (let offset = 0; offset < AES_BLOCK; offset++) {
          plain[at + offset] ^= bytes[start + at - AES_BLOCK + offset] ^ vectors[index][offset];
        }
      }
      bytes.set(plain, start);
      onProgress(start + plain.length);
    }
  };
}

import { aesCbcEncrypt, aesKeySchedule } from '../crypto/aes';
import { randomBytes } from '../crypto/random';
import { sha256, sha384, sha512 } from '../crypto/sha2';
import { concat, latin1Bytes } from '../pdf/bytes';
import { dict, integer, name, string } from '../pdf/objects';
import { aesContentLength, encryptAesContent, type SecurityHandler } from './security-handler';

const NOTHING = new Uint8Array(0);
const ZERO_IV = new Uint8Array(16);
const HASHES = [sha256, sha384, sha512];

/**
 * ISO 32000-2 algorithm 2.B, the deliberately slow hash of revision 6. `userEntry` is the
 * 48-byte /U when hashing the owner password and empty otherwise.
 */
function hardenedHash(password: Uint8Array, salt: Uint8Array, userEntry: Uint8Array): Uint8Array {
  let key = sha256(concat(password, salt, userEntry));
  for (let round = 1; ; round++) {
    const unit = concat(password, key, userEntry);
    const block = new Uint8Array(unit.length * 64);
    for (let offset = 0; offset < block.length; offset += unit.length) block.set(unit, offset);
    aesCbcEncrypt(aesKeySchedule(key.subarray(0, 16)), key.subarray(16, 32), block, block, 0);
    // The first 16 bytes as a big-endian number modulo 3 pick the next hash; 256 is 1 modulo 3,
    // so the sum of the bytes has the same remainder.
    let sum = 0;
    for (let i = 0; i < 16; i++) sum += block[i];
    key = HASHES[sum % 3](block);
    if (round >= 64 && block[block.length - 1] <= round - 32) return key.subarray(0, 32);
  }
}

/** Algorithms 8 and 9, first half: the hash of the password, then the two salts that went into it. */
function passwordEntry(password: Uint8Array, userEntry: Uint8Array): Uint8Array {
  const validationSalt = randomBytes(8);
  const keySalt = randomBytes(8);
  return concat(hardenedHash(password, validationSalt, userEntry), validationSalt, keySalt);
}

/** Algorithms 8 and 9, second half: the file key encrypted under a key made from the password. */
function wrappedFileKey(fileKey: Uint8Array, password: Uint8Array, entry: Uint8Array, userEntry: Uint8Array): Uint8Array {
  const wrapped = new Uint8Array(32);
  const key = hardenedHash(password, entry.subarray(40, 48), userEntry);
  aesCbcEncrypt(aesKeySchedule(key), ZERO_IV, fileKey, wrapped, 0);
  return wrapped;
}

/**
 * The standard security handler, revision 6, with the AESV3 crypt filter: AES-256 under a random
 * file key that each password unlocks separately. Passwords are UTF-8, at most 127 bytes.
 *
 * Without an owner password nobody is ever to open the file as its owner. /O and /OE are then
 * random bytes: exactly what a random password that was thrown away would leave behind, as far
 * as anyone without that password can tell, and it saves two of the four slow hashes, the larger
 * two. A reader never touches /O or /OE while checking the user password (algorithm 2.A).
 */
export function createAes256Handler(
  userPassword: Uint8Array,
  ownerPassword: Uint8Array | undefined,
  permissions: number,
): SecurityHandler {
  const fileKey = randomBytes(32);
  const schedule = aesKeySchedule(fileKey);
  const userEntry = passwordEntry(userPassword, NOTHING);
  const ownerEntry = ownerPassword ? passwordEntry(ownerPassword, userEntry) : randomBytes(48);
  const ownerKeyEntry = ownerPassword ? wrappedFileKey(fileKey, ownerPassword, ownerEntry, userEntry) : randomBytes(32);

  // Algorithm 10: /Perms repeats /P under the file key, so a reader can tell if /P was edited.
  // One block under a zero IV is ECB.
  const permissionBlock = new Uint8Array(16).fill(0xff);
  new DataView(permissionBlock.buffer).setInt32(0, permissions, true);
  permissionBlock.set(latin1Bytes('Tadb'), 8);
  permissionBlock.set(randomBytes(4), 12);
  const permissionEntry = new Uint8Array(16);
  aesCbcEncrypt(schedule, ZERO_IV, permissionBlock, permissionEntry, 0);

  return {
    dictionary: dict({
      Filter: name('Standard'),
      V: integer(5),
      R: integer(6),
      Length: integer(256),
      CF: dict({ StdCF: dict({ AuthEvent: name('DocOpen'), CFM: name('AESV3'), Length: integer(32) }) }),
      StmF: name('StdCF'),
      StrF: name('StdCF'),
      O: string(ownerEntry),
      U: string(userEntry),
      OE: string(ownerKeyEntry),
      UE: string(wrappedFileKey(fileKey, userPassword, userEntry, NOTHING)),
      P: integer(permissions),
      Perms: string(permissionEntry),
    }),
    version: { major: 1, minor: 7 },
    extensionLevel: 8,
    encryptedLength: aesContentLength,
    encrypt: (data, _number, _generation, output, offset) => encryptAesContent(schedule, data, output, offset),
  };
}

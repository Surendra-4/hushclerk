import { aesKeySchedule } from '../crypto/aes';
import { md5 } from '../crypto/md5';
import { rc4 } from '../crypto/rc4';
import { concat, latin1Bytes } from '../pdf/bytes';
import { dict, integer, name, string } from '../pdf/objects';
import { aesContentLength, encryptAesContent, type SecurityHandler } from './security-handler';

/** The 32 bytes that pad every password (ISO 32000-1 7.6.3.3, algorithm 2). */
const PADDING = Uint8Array.of(
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
);
/** "sAlT": mixed into each object's key when the cipher is AES (algorithm 1). */
const AES_SALT = latin1Bytes('sAlT');

const padded = (password: Uint8Array): Uint8Array => concat(password, PADDING).subarray(0, 32);

/** Revision 3 and later hash fifty more times to slow down password guessing. */
function strengthenedMd5(data: Uint8Array): Uint8Array {
  let digest = md5(data);
  for (let i = 0; i < 50; i++) digest = md5(digest);
  return digest;
}

/** RC4 applied twenty times, the key XORed with the pass number (algorithms 3 and 5). */
function rc4Cascade(key: Uint8Array, data: Uint8Array): Uint8Array {
  let result = data;
  for (let pass = 0; pass < 20; pass++) result = rc4(key.map((byte) => byte ^ pass), result);
  return result;
}

/**
 * The standard security handler, revision 4, with the AESV2 crypt filter: AES-128 for content,
 * while the password checks still rest on MD5 and RC4 as in revision 3. Passwords are byte
 * strings of which the first 32 count.
 */
export function createAes128Handler(
  userPassword: Uint8Array,
  ownerPassword: Uint8Array,
  permissions: number,
  documentId: Uint8Array,
): SecurityHandler {
  // Algorithm 3: /O is the user password encrypted under the owner password.
  const ownerEntry = rc4Cascade(strengthenedMd5(padded(ownerPassword)), padded(userPassword));
  // Algorithm 2: the file key depends on the user password, /O, /P and the document ID.
  const permissionBytes = new Uint8Array(4);
  new DataView(permissionBytes.buffer).setInt32(0, permissions, true);
  const fileKey = strengthenedMd5(concat(padded(userPassword), ownerEntry, permissionBytes, documentId));
  // Algorithm 5: /U lets a reader recognise the user password; its second half is arbitrary.
  const userEntry = concat(rc4Cascade(fileKey, md5(concat(PADDING, documentId))), new Uint8Array(16));

  // Algorithm 1: every object has its own key. An object's strings arrive together, so
  // remembering the last key saves most derivations.
  let current: { number: number; generation: number; schedule: Uint32Array } | undefined;
  const scheduleFor = (number: number, generation: number): Uint32Array => {
    if (current?.number !== number || current.generation !== generation) {
      const identity = Uint8Array.of(number, number >> 8, number >> 16, generation, generation >> 8);
      current = { number, generation, schedule: aesKeySchedule(md5(concat(fileKey, identity, AES_SALT))) };
    }
    return current.schedule;
  };

  return {
    dictionary: dict({
      Filter: name('Standard'),
      V: integer(4),
      R: integer(4),
      Length: integer(128),
      CF: dict({ StdCF: dict({ AuthEvent: name('DocOpen'), CFM: name('AESV2'), Length: integer(16) }) }),
      StmF: name('StdCF'),
      StrF: name('StdCF'),
      O: string(ownerEntry),
      U: string(userEntry),
      P: integer(permissions),
    }),
    version: { major: 1, minor: 6 },
    encryptedLength: aesContentLength,
    encrypt: (data, number, generation, output, offset) =>
      encryptAesContent(scheduleFor(number, generation), data, output, offset),
  };
}

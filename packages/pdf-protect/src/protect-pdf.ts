import type { PdfEncryption, ProtectPdf } from './api';
import { randomBytes } from './crypto/random';
import { passwordBytes } from './password';
import { PdfProtectError } from './pdf-protect-error';
import { indexOf, latin1Bytes } from './pdf/bytes';
import { readCrossReferences } from './pdf/cross-references';
import { isNull, lookup } from './pdf/objects';
import { recoverCrossReferences } from './pdf/recover';
import { StructureError } from './pdf/structure-error';
import { createAes128Handler } from './security/aes-128-handler';
import { createAes256Handler } from './security/aes-256-handler';
import { permissionBits } from './security/permissions';
import type { SecurityHandler } from './security/security-handler';
import { writeProtected } from './write-protected';

const HEADER = latin1Bytes('%PDF-');
/** Readers accept a header that starts anywhere in the first 1024 bytes. */
const HEADER_WINDOW = 1024;

function usablePassword(password: string, encryption: PdfEncryption, role: 'user' | 'owner'): Uint8Array {
  const bytes = passwordBytes(password, encryption);
  if (bytes !== undefined) return bytes;
  throw new PdfProtectError(
    'unsupported-password',
    `The ${role} password cannot be used: PDF readers only agree on the letters, digits, punctuation and space of ASCII` +
      (encryption === 'aes-256' ? ', and on at most 127 characters.' : '.'),
  );
}

/**
 * Returns a copy of `pdf` that opens only with `options.userPassword`.
 *
 * The document itself is carried over as it is: objects keep their numbers and content, and only
 * strings and streams are replaced by their ciphertext. Every call draws a new file key, salts,
 * initialisation vectors and document ID.
 *
 * Whoever opens the file types the password into a reader that encodes it in its own way, so a
 * password is accepted only if every reader derives the same bytes from it: printable ASCII
 * (U+0020 to U+007E) under both encryptions. Accented letters, other scripts, tabs, line breaks
 * and non-breaking spaces are refused rather than risk a file that will not open. With `aes-128`
 * only the first 32 characters count; with `aes-256` more than 127 characters are refused.
 * The same rules hold for `ownerPassword`; an empty one counts as not given.
 *
 * Rejects with PdfProtectError:
 * - `empty-password`: the user password is empty;
 * - `unsupported-password`: a password is refused as described above;
 * - `not-pdf`: the bytes hold no PDF header;
 * - `already-encrypted`: the PDF is encrypted, whether or not it asks for a password;
 * - `damaged`: the PDF's structure cannot be read, even by scanning it for objects.
 */
export const protectPdf: ProtectPdf = async (pdf, options) => {
  const encryption = options.encryption ?? 'aes-256';
  if (!options.userPassword) throw new PdfProtectError('empty-password', 'The user password is empty.');
  const userPassword = usablePassword(options.userPassword, encryption, 'user');
  const ownerPassword = options.ownerPassword ? usablePassword(options.ownerPassword, encryption, 'owner') : undefined;

  const header = indexOf(pdf, HEADER, 0, Math.min(pdf.length, HEADER_WINDOW + HEADER.length));
  if (header === -1) throw new PdfProtectError('not-pdf', 'The file is not a PDF: it has no %PDF- header.');
  // Offsets inside a PDF count from its header, which stray bytes sometimes precede.
  const bytes = pdf.subarray(header);

  const documentId = randomBytes(16);
  const permissions = permissionBits(options.allow);
  let security: SecurityHandler | undefined;
  let damage: StructureError | undefined;
  // First trust the file's own cross-reference data; if the file turns out not to match it,
  // find the objects by scanning, as readers do.
  for (const read of [readCrossReferences, recoverCrossReferences]) {
    try {
      const references = read(bytes);
      if (!isNull(lookup(references.trailer, 'Encrypt'))) {
        throw new PdfProtectError('already-encrypted', 'The PDF is already encrypted.');
      }
      // With no owner password given, nobody is meant to lift the restrictions. For AES-128 that
      // is 32 random bytes kept nowhere, a password no one can type; AES-256 has a shorter way.
      security ??=
        encryption === 'aes-128'
          ? createAes128Handler(userPassword, ownerPassword ?? randomBytes(32), permissions, documentId)
          : createAes256Handler(userPassword, ownerPassword, permissions);
      return writeProtected(bytes, references, security, documentId);
    } catch (error) {
      if (!(error instanceof StructureError)) throw error;
      damage = error;
    }
  }
  throw new PdfProtectError('damaged', `The PDF is damaged: ${damage?.message ?? 'its structure cannot be read'}.`, {
    cause: damage,
  });
};

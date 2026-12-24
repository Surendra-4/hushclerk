import type { PasswordProblem, PdfEncryption } from './api';
import { latin1Bytes } from './pdf/bytes';

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
/** Revision 6 passwords end after 127 bytes (ISO 32000-2 7.6.4.3.2), and not every reader cuts longer ones off. */
const MAX_AES_256_LENGTH = 127;

/**
 * The bytes a reader derives from the password as typed, or undefined when readers would not all
 * derive the same bytes, in which case the file would open in some of them and not in others.
 *
 * The two revisions define passwords differently, and readers follow neither definition closely:
 * - AES-128 (revision 4) uses PDFDocEncoding, but given "ë" readers variously try that, Latin-1
 *   or UTF-8, and a character outside Latin-1 has no defined bytes at all.
 * - AES-256 (revision 6) uses UTF-8 after SASLprep normalisation, which Acrobat applies, most
 *   other readers skip, and a few apply so strictly that they refuse characters newer than
 *   Unicode 3.2.
 * Printable ASCII is where every definition and every reader agree: it is its own encoding in
 * PDFDocEncoding and UTF-8 alike, and SASLprep leaves it unchanged. Nothing else is accepted.
 */
export function passwordBytes(password: string, encryption: PdfEncryption): Uint8Array | undefined {
  if (password === '' || passwordProblem(password, encryption) !== undefined) return undefined;
  return latin1Bytes(password);
}

/**
 * Why readers would not all accept a password under an encryption, or undefined when they would.
 * An empty password has no problem of this kind; whether it is allowed is the caller's question.
 */
export function passwordProblem(password: string, encryption: PdfEncryption): PasswordProblem | undefined {
  if (!PRINTABLE_ASCII.test(password)) return 'characters';
  if (encryption === 'aes-256' && password.length > MAX_AES_256_LENGTH) return 'too-long';
  return undefined;
}

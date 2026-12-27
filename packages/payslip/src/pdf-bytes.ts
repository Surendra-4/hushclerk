import { sha256 } from '@odt/pdf-protect';
import { PayslipError } from './payslip-error';

const MARKER = [0x25, 0x50, 0x44, 0x46, 0x2d];
/** Readers accept "%PDF-" anywhere in the first 1024 bytes (PDF 1.7, appendix H, implementation note 13). */
const SEARCHED = 1024;

/** Object number and generation of a page: what both PDF libraries can name a page by. */
export interface PageRef {
  num: number;
  gen: number;
}

export const PROTECTED_MESSAGE =
  'This PDF is password-protected or restricted. Save a copy without protection and use that.';

/**
 * SHA-256 of a file, in hexadecimal digits. The browser works it out beside this thread, which goes on meanwhile.
 * It has its own only for a page that came over https or from this computer: elsewhere the same is worked out here,
 * slowly for a big file.
 */
export async function digestOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = crypto.subtle === undefined ? sha256(bytes) : new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Throws 'not-pdf' for a file that does not start as a PDF does. */
export function checkIsPdf(bytes: Uint8Array): void {
  const last = Math.min(bytes.length, SEARCHED) - MARKER.length;
  for (let at = 0; at <= last; at++) {
    if (MARKER.every((byte, offset) => bytes[at + offset] === byte)) return;
  }
  throw new PayslipError('not-pdf', 'This file is not a PDF.');
}

/** Reads the whole file. Throws 'not-pdf' when it is none. */
export async function readPdf(pdf: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  checkIsPdf(bytes);
  return bytes;
}

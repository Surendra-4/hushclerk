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

/** Reads the whole file. Throws 'not-pdf' when it does not start as a PDF does. */
export async function readPdf(pdf: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const last = Math.min(bytes.length, SEARCHED) - MARKER.length;
  for (let at = 0; at <= last; at++) {
    if (MARKER.every((byte, offset) => bytes[at + offset] === byte)) return bytes;
  }
  throw new PayslipError('not-pdf', 'This file is not a PDF.');
}

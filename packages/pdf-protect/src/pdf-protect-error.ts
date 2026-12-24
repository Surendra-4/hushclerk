import type { PdfProtectErrorCode } from './api';

/** Why a PDF could not be protected. `code` is stable; `message` is one plain sentence. */
export class PdfProtectError extends Error {
  override readonly name = 'PdfProtectError';
  readonly code: PdfProtectErrorCode;

  constructor(code: PdfProtectErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

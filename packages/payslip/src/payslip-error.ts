import type { PayslipErrorCode } from './api';

export interface PayslipErrorOptions extends ErrorOptions {
  file?: number;
}

/** Why a payroll PDF could not be analysed or split. `code` is stable; `message` is one plain sentence. */
export class PayslipError extends Error {
  override readonly name = 'PayslipError';
  readonly code: PayslipErrorCode;
  /** Where one file stopped a build: which of `BuildRequest.files`. */
  readonly file: number | undefined;

  constructor(code: PayslipErrorCode, message: string, options: PayslipErrorOptions = {}) {
    super(message, options);
    this.code = code;
    this.file = options.file;
  }
}

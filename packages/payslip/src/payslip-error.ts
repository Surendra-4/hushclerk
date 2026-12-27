import type { PayslipErrorCode } from './api';

export interface PayslipErrorOptions extends ErrorOptions {
  files?: readonly number[];
}

/** Why a payroll PDF could not be analysed or split. `code` is stable; `message` is one plain sentence. */
export class PayslipError extends Error {
  override readonly name = 'PayslipError';
  readonly code: PayslipErrorCode;
  /** Where files stopped a build: which of `BuildRequest.files`. */
  readonly files: readonly number[];

  constructor(code: PayslipErrorCode, message: string, options: PayslipErrorOptions = {}) {
    super(message, options);
    this.code = code;
    this.files = options.files ?? [];
  }
}

import type { PayslipErrorCode } from './api';

/** Why a payroll PDF could not be analysed or split. `code` is stable; `message` is one plain sentence. */
export class PayslipError extends Error {
  override readonly name = 'PayslipError';
  readonly code: PayslipErrorCode;

  constructor(code: PayslipErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

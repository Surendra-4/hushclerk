import type { LicenseErrorCode } from './api';

/** Why a license key was turned down. `code` is stable; `message` is for logs and the seller. */
export class LicenseError extends Error {
  override readonly name = 'LicenseError';
  readonly code: LicenseErrorCode;

  constructor(code: LicenseErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function malformed(message: string): LicenseError {
  return new LicenseError('malformed', message);
}

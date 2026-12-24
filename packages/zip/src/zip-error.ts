import type { ZipErrorCode } from './api';

/** The error every archive problem is reported with; `code` says which problem it is. */
export class ZipError extends Error {
  readonly code: ZipErrorCode;

  constructor(code: ZipErrorCode, message: string) {
    super(message);
    this.name = 'ZipError';
    this.code = code;
  }
}

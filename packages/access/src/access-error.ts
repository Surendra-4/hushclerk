import type { AccessErrorCode } from './api';

/** Why a database could not be opened or read. `code` is stable; `message` is a plain sentence. */
export class AccessError extends Error {
  override readonly name = 'AccessError';
  readonly code: AccessErrorCode;

  constructor(code: AccessErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/** The error for a structure that cannot be followed: a page outside the file, a pointer that loops. */
export function damaged(detail: string): AccessError {
  return new AccessError('damaged', `The database is damaged: ${detail}`);
}

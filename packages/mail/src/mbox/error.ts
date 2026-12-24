/**
 * - `not-mbox`: the file does not begin with the "From " line that starts every mbox message.
 * - `empty`: the file has no content.
 * - `damaged`: the one message asked for cannot be parsed.
 * - `not-found`: no folder, message or attachment has the id that was passed.
 */
export type MboxErrorCode = 'not-mbox' | 'empty' | 'damaged' | 'not-found';

/** The error every problem with an mbox file is reported with; `code` says which. */
export class MboxError extends Error {
  readonly code: MboxErrorCode;

  constructor(code: MboxErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MboxError';
    this.code = code;
  }
}

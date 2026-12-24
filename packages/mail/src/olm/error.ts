/**
 * - `not-olm`: the file is not an archive Outlook for Mac wrote.
 * - `damaged`: the archive, or the one message or attachment asked for, is cut short or corrupt.
 * - `no-mail`: an Outlook for Mac archive that holds no mail folders (contacts or calendar only).
 * - `not-found`: no folder, message or attachment has the id that was passed.
 */
export type OlmErrorCode = 'not-olm' | 'damaged' | 'no-mail' | 'not-found';

/** The error every problem with an Outlook for Mac archive is reported with; `code` says which. */
export class OlmError extends Error {
  readonly code: OlmErrorCode;

  constructor(code: OlmErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'OlmError';
    this.code = code;
  }
}

export type MailExportErrorCode =
  /** The AbortSignal fired; nothing was returned. */
  | 'aborted'
  /** The request names a folder the mailbox does not have, or asks for PDFs without fonts. */
  | 'bad-request'
  /** A font is not a TrueType or OpenType file this package can read and subset. */
  | 'bad-font'
  /** The time zone is not one the runtime knows. */
  | 'bad-time-zone';

/** Why an export could not start or was stopped. `code` is stable; `message` is for logs. */
export class MailExportError extends Error {
  override readonly name = 'MailExportError';
  readonly code: MailExportErrorCode;

  constructor(code: MailExportErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/**
 * - `stopped`: work the page turned away from (an opening overtaken by another file, a search or
 *   an export that was cancelled). Not a failure.
 * - `no-mailbox`: a call that needs an open mailbox arrived when none was open.
 * - `not-found`: no folder or message of several files opened together has the id that was passed.
 */
export type MailToolErrorCode = 'stopped' | 'no-mailbox' | 'not-found';

/** A failure of the mail tool itself, as opposed to one a reader or an exporter reports about a file. */
export class MailToolError extends Error {
  override readonly name = 'MailToolError';
  readonly code: MailToolErrorCode;

  constructor(code: MailToolErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

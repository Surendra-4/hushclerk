export type XerExportErrorCode =
  /** A PDF was asked for without a font. */
  | 'bad-request'
  /** A font is not a TrueType file this package can read and subset. */
  | 'bad-font';

/** Why an export could not be made. `code` is stable; `message` is for logs. */
export class XerExportError extends Error {
  override readonly name = 'XerExportError';
  readonly code: XerExportErrorCode;

  constructor(code: XerExportErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

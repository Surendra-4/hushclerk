/**
 * - `not-eml`: a file does not begin with mail headers, so it is not a saved email message.
 * - `empty`: no files were given, or a file has no content.
 * - `damaged`: the one message asked for cannot be parsed.
 * - `not-found`: no folder, message or attachment has the id that was passed.
 */
export type EmlErrorCode = 'not-eml' | 'empty' | 'damaged' | 'not-found';

/** The error every problem with .eml files is reported with; `code` says which, `fileName` where. */
export class EmlError extends Error {
  readonly code: EmlErrorCode;
  /** The file the problem is in; null when it is not about one file. */
  readonly fileName: string | null;

  constructor(code: EmlErrorCode, message: string, fileName: string | null, options?: ErrorOptions) {
    super(message, options);
    this.name = 'EmlError';
    this.code = code;
    this.fileName = fileName;
  }
}

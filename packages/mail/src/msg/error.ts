/**
 * - `not-msg`: a file is not an Outlook message: not a compound file at all, or one that holds
 *   something else (an old Word or Excel document has the same container).
 * - `empty`: no files were given, or a file has no content.
 * - `damaged`: the file is cut short or its structure is corrupt.
 * - `not-found`: no folder, message or attachment has the id that was passed.
 */
export type MsgErrorCode = 'not-msg' | 'empty' | 'damaged' | 'not-found';

/** The error every problem with .msg files is reported with; `code` says which, `fileName` where. */
export class MsgError extends Error {
  readonly code: MsgErrorCode;
  /** The file the problem is in; null when it is not about one file. */
  readonly fileName: string | null;

  constructor(code: MsgErrorCode, message: string, fileName: string | null = null, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MsgError';
    this.code = code;
    this.fileName = fileName;
  }
}

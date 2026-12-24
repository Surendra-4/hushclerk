export type XerErrorCode =
  /** The bytes are not a P6 XER export at all. */
  | 'not-xer'
  /** The file is a P6 XML export, which is a different format with the same content. */
  | 'p6-xml'
  /** The file stops before its end marker: a download, copy or attachment was cut short. */
  | 'truncated'
  /** A valid XER file without a project in it, such as an export of resources or roles alone. */
  | 'no-project';

/** Thrown when a file cannot be read as a P6 schedule; `code` says why, for the screen to explain. */
export class XerError extends Error {
  override readonly name = 'XerError';
  readonly code: XerErrorCode;

  constructor(code: XerErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

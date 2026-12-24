export type SheetErrorCode =
  | 'no-sheets'
  | 'too-many-columns'
  | 'unsupported-format'
  | 'encrypted'
  | 'corrupt';

/** Why a spreadsheet could not be written or read. `code` is stable; `message` is for logs. */
export class SheetError extends Error {
  override readonly name = 'SheetError';
  readonly code: SheetErrorCode;

  constructor(code: SheetErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

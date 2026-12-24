/**
 * Contract for @odt/pdf-protect: put an open password on a PDF, entirely on the visitor's machine.
 * Runs in browsers, Web Workers and Node 22.
 */

/**
 * 'aes-256' is the current PDF 2.0 standard. 'aes-128' is weaker but opens in older and simpler
 * readers, including some phone apps that reject AES-256 files.
 */
export type PdfEncryption = 'aes-256' | 'aes-128';

export interface ProtectOptions {
  /** Password a reader must type to open the file. */
  userPassword: string;
  /** Password that lifts the restrictions below. Default: a random one that is thrown away. */
  ownerPassword?: string;
  /** Default 'aes-256'. */
  encryption?: PdfEncryption;
  /** What a reader who opened the file may do. Each defaults to true. */
  allow?: {
    printing?: boolean;
    copying?: boolean;
    modifying?: boolean;
  };
}

/**
 * `unsupported-password` is a password that PDF readers would not all read the same way: anything
 * outside printable ASCII, or too long for the chosen encryption.
 */
export type PdfProtectErrorCode =
  | 'not-pdf'
  | 'already-encrypted'
  | 'damaged'
  | 'empty-password'
  | 'unsupported-password';

/**
 * What makes a password unusable: characters outside printable ASCII, or more characters than the
 * encryption reads.
 */
export type PasswordProblem = 'characters' | 'too-long';

/** Returns an encrypted copy of `pdf`. Rejects with PdfProtectError. */
export type ProtectPdf = (pdf: Uint8Array, options: ProtectOptions) => Promise<Uint8Array>;

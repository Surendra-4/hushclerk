/** Thrown when input is not well-formed XML, or is in an encoding this package does not read. */
export class XmlSyntaxError extends Error {
  readonly code = 'xml-syntax';
  /**
   * Where the problem is: a character offset into the scanned string, or a byte offset when
   * thrown by decodeXml. A construct cut short by the end of input is reported at its start.
   */
  readonly offset: number;

  constructor(message: string, offset: number) {
    super(`${message} (at offset ${offset})`);
    this.name = 'XmlSyntaxError';
    this.offset = offset;
  }
}

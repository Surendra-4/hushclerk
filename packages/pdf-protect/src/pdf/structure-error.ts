/**
 * The file does not hold together the way its cross-reference data says. Internal: the caller
 * retries by scanning the file for objects, and reports `damaged` if that fails as well.
 */
export class StructureError extends Error {
  override readonly name = 'StructureError';
}

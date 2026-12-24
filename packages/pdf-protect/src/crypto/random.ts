/** Cryptographically strong random bytes; `crypto.getRandomValues` exists in pages, workers and Node. */
export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

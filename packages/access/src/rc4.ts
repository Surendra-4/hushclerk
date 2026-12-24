const state = new Uint8Array(256);

/**
 * RC4 over `bytes[start, end)`, in place. Access uses it to mask the file header, to encode the
 * pages of an "encoded" .mdb, and in the first encryption scheme of .accdb files. No browser
 * offers it, hence this copy.
 */
export function rc4(key: Uint8Array, bytes: Uint8Array, start: number, end: number): void {
  for (let i = 0; i < 256; i++) state[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    const si = state[i];
    j = (j + si + key[i % key.length]) & 0xff;
    state[i] = state[j];
    state[j] = si;
  }
  for (let at = start, i = 0, j = 0; at < end; at++) {
    i = (i + 1) & 0xff;
    const si = state[i];
    j = (j + si) & 0xff;
    const sj = state[j];
    state[i] = sj;
    state[j] = si;
    bytes[at] ^= state[(si + sj) & 0xff];
  }
}

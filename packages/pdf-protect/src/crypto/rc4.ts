/** RC4. Revision 4 still wraps its password check values with it, even when the content is AES. */
export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const state = new Uint8Array(256);
  for (let i = 0; i < 256; i++) state[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    const swap = state[i];
    j = (j + swap + key[i % key.length]) & 255;
    state[i] = state[j];
    state[j] = swap;
  }

  const output = new Uint8Array(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    const swap = state[i];
    j = (j + swap) & 255;
    state[i] = state[j];
    state[j] = swap;
    output[n] = data[n] ^ state[(state[i] + swap) & 255];
  }
  return output;
}

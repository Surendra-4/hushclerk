const SBOX = new Uint8Array(256);
// TABLES[n][x] is the MixColumns product of S-box output x, rotated right by n bytes.
const TABLES = [0, 1, 2, 3].map(() => new Uint32Array(256));

const xtime = (value: number): number => ((value << 1) ^ (value & 0x80 ? 0x11b : 0)) & 0xff;
const rotateLeft8 = (value: number, bits: number): number => ((value << bits) | (value >> (8 - bits))) & 0xff;

// The S-box is the multiplicative inverse in GF(2^8) followed by an affine map (FIPS 197, 5.1.1).
// Walking the field with the generator 3 yields every element together with its inverse.
for (let element = 1, inverse = 1; ; ) {
  element ^= xtime(element);
  inverse ^= inverse << 1;
  inverse ^= inverse << 2;
  inverse ^= inverse << 4;
  inverse &= 0xff;
  if (inverse & 0x80) inverse ^= 0x09;
  SBOX[element] =
    inverse ^
    rotateLeft8(inverse, 1) ^
    rotateLeft8(inverse, 2) ^
    rotateLeft8(inverse, 3) ^
    rotateLeft8(inverse, 4) ^
    0x63;
  if (element === 1) break;
}
SBOX[0] = 0x63;

for (let x = 0; x < 256; x++) {
  const s = SBOX[x];
  const doubled = xtime(s);
  const word = ((doubled << 24) | (s << 16) | (s << 8) | (doubled ^ s)) >>> 0;
  for (let n = 0; n < 4; n++) TABLES[n][x] = (word >>> (8 * n)) | (word << (32 - 8 * n));
}

const substitute = (word: number): number =>
  (SBOX[word >>> 24] << 24) | (SBOX[(word >>> 16) & 255] << 16) | (SBOX[(word >>> 8) & 255] << 8) | SBOX[word & 255];

/** Expands a 16- or 32-byte AES key into the words every round mixes in. */
export function aesKeySchedule(key: Uint8Array): Uint32Array {
  const keyWords = key.length / 4;
  const schedule = new Uint32Array(4 * (keyWords + 7));
  const view = new DataView(key.buffer, key.byteOffset, key.byteLength);
  for (let i = 0; i < keyWords; i++) schedule[i] = view.getUint32(i * 4);
  for (let i = keyWords, roundConstant = 1; i < schedule.length; i++) {
    let word = schedule[i - 1];
    if (i % keyWords === 0) {
      word = substitute((word << 8) | (word >>> 24)) ^ (roundConstant << 24);
      roundConstant = xtime(roundConstant);
    } else if (keyWords === 8 && i % 8 === 4) {
      word = substitute(word);
    }
    schedule[i] = schedule[i - keyWords] ^ word;
  }
  return schedule;
}

/**
 * AES-CBC without padding: encrypts `input`, a whole number of 16-byte blocks, into `output`
 * starting at `outputOffset`. `iv` is the 16 bytes chained into the first block.
 */
export function aesCbcEncrypt(
  schedule: Uint32Array,
  iv: Uint8Array,
  input: Uint8Array,
  output: Uint8Array,
  outputOffset: number,
): void {
  const [t0, t1, t2, t3] = TABLES;
  const lastRound = schedule.length - 4;
  const source = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const target = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const chain = new DataView(iv.buffer, iv.byteOffset, iv.byteLength);
  let c0 = chain.getUint32(0);
  let c1 = chain.getUint32(4);
  let c2 = chain.getUint32(8);
  let c3 = chain.getUint32(12);

  for (let block = 0; block < input.length; block += 16) {
    let s0 = source.getUint32(block) ^ c0 ^ schedule[0];
    let s1 = source.getUint32(block + 4) ^ c1 ^ schedule[1];
    let s2 = source.getUint32(block + 8) ^ c2 ^ schedule[2];
    let s3 = source.getUint32(block + 12) ^ c3 ^ schedule[3];
    for (let round = 4; round < lastRound; round += 4) {
      const n0 = t0[s0 >>> 24] ^ t1[(s1 >>> 16) & 255] ^ t2[(s2 >>> 8) & 255] ^ t3[s3 & 255] ^ schedule[round];
      const n1 = t0[s1 >>> 24] ^ t1[(s2 >>> 16) & 255] ^ t2[(s3 >>> 8) & 255] ^ t3[s0 & 255] ^ schedule[round + 1];
      const n2 = t0[s2 >>> 24] ^ t1[(s3 >>> 16) & 255] ^ t2[(s0 >>> 8) & 255] ^ t3[s1 & 255] ^ schedule[round + 2];
      const n3 = t0[s3 >>> 24] ^ t1[(s0 >>> 16) & 255] ^ t2[(s1 >>> 8) & 255] ^ t3[s2 & 255] ^ schedule[round + 3];
      s0 = n0;
      s1 = n1;
      s2 = n2;
      s3 = n3;
    }
    c0 =
      ((SBOX[s0 >>> 24] << 24) | (SBOX[(s1 >>> 16) & 255] << 16) | (SBOX[(s2 >>> 8) & 255] << 8) | SBOX[s3 & 255]) ^
      schedule[lastRound];
    c1 =
      ((SBOX[s1 >>> 24] << 24) | (SBOX[(s2 >>> 16) & 255] << 16) | (SBOX[(s3 >>> 8) & 255] << 8) | SBOX[s0 & 255]) ^
      schedule[lastRound + 1];
    c2 =
      ((SBOX[s2 >>> 24] << 24) | (SBOX[(s3 >>> 16) & 255] << 16) | (SBOX[(s0 >>> 8) & 255] << 8) | SBOX[s1 & 255]) ^
      schedule[lastRound + 2];
    c3 =
      ((SBOX[s3 >>> 24] << 24) | (SBOX[(s0 >>> 16) & 255] << 16) | (SBOX[(s1 >>> 8) & 255] << 8) | SBOX[s2 & 255]) ^
      schedule[lastRound + 3];
    target.setUint32(outputOffset + block, c0);
    target.setUint32(outputOffset + block + 4, c1);
    target.setUint32(outputOffset + block + 8, c2);
    target.setUint32(outputOffset + block + 12, c3);
  }
}

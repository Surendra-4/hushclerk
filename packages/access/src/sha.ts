/**
 * SHA-1 and SHA-2, synchronous. Office stretches a password with 50,000 or 100,000 chained
 * hashes and derives a key or vector per page; through Web Crypto each of those is a round trip
 * to another thread, which made opening an encrypted database take ten seconds and more.
 */

export type Hash = (data: Uint8Array) => Uint8Array<ArrayBuffer>;

/** The message followed by a 1 bit, zeros, and its length in bits, filling whole blocks (FIPS 180-4, 5.1). */
function padded(data: Uint8Array, blockSize: number): DataView {
  const lengthField = blockSize / 8;
  const size = Math.ceil((data.length + 1 + lengthField) / blockSize) * blockSize;
  const bytes = new Uint8Array(size);
  bytes.set(data);
  bytes[data.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(size - 8, Math.floor(data.length / 0x2000_0000));
  view.setUint32(size - 4, data.length * 8);
  return view;
}

function digestOf(state: Int32Array, words: number): Uint8Array<ArrayBuffer> {
  const digest = new Uint8Array(words * 4);
  const view = new DataView(digest.buffer);
  for (let word = 0; word < words; word++) view.setInt32(word * 4, state[word]);
  return digest;
}

const SHA1_ROUND_CONSTANTS = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6];

/** Working space, shared between calls: the stretching loop makes a hundred thousand of them. */
const w = new Int32Array(80);
const wh = new Int32Array(80);
const wl = new Int32Array(80);

/** SHA-1, which the encryption of Access 2007 and the first "agile" files is built on. */
export const sha1: Hash = (data) => {
  const message = padded(data, 64);
  const state = Int32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0);
  for (let block = 0; block < message.byteLength; block += 64) {
    for (let t = 0; t < 16; t++) w[t] = message.getInt32(block + t * 4);
    for (let t = 16; t < 80; t++) {
      const mixed = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
      w[t] = (mixed << 1) | (mixed >>> 31);
    }
    let [a, b, c, d, e] = state;
    for (let t = 0; t < 80; t++) {
      const round = Math.floor(t / 20);
      const f = round === 0 ? (b & c) | (~b & d) : round === 2 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const next = (((a << 5) | (a >>> 27)) + f + e + SHA1_ROUND_CONSTANTS[round] + w[t]) | 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = next;
    }
    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
    state[4] += e;
  }
  return digestOf(state, 5);
};

/** Floor of the `degree`-th root of `value`, by Newton's method from above. */
function integerRoot(value: bigint, degree: bigint): bigint {
  let estimate = 1n << (BigInt(value.toString(2).length) / degree + 1n);
  for (;;) {
    const next = ((degree - 1n) * estimate + value / estimate ** (degree - 1n)) / degree;
    if (next >= estimate) return estimate;
    estimate = next;
  }
}

/**
 * SHA-2's constants are defined, not arbitrary: the first 64 bits of the fractional parts of
 * the square roots (starting values) and cube roots (round constants) of the first primes; the
 * 32-bit variants take the upper half. Computing them once leaves no table to mistype.
 */
interface Sha2Constants {
  /** Starting values as pairs of high and low words. SHA-384 takes its own from the next eight primes. */
  start512: Int32Array;
  start384: Int32Array;
  /** SHA-256 starts from the high words of SHA-512's values. */
  start256: Int32Array;
  roundHigh: Int32Array;
  roundLow: Int32Array;
}

let constants: Sha2Constants | undefined;

function sha2Constants(): Sha2Constants {
  if (constants !== undefined) return constants;
  const primes: bigint[] = [];
  for (let candidate = 2n; primes.length < 80; candidate++) {
    if (primes.every((prime) => candidate % prime !== 0n)) primes.push(candidate);
  }
  const fraction = (prime: bigint, degree: bigint): bigint =>
    integerRoot(prime << (64n * degree), degree) & 0xffff_ffff_ffff_ffffn;
  const high = (value: bigint): number => Number(BigInt.asIntN(32, value >> 32n));
  const low = (value: bigint): number => Number(BigInt.asIntN(32, value));
  const squareRoots = primes.slice(0, 16).map((prime) => fraction(prime, 2n));
  const cubeRoots = primes.map((prime) => fraction(prime, 3n));
  const pairs = (values: bigint[]): Int32Array => Int32Array.from(values.flatMap((value) => [high(value), low(value)]));
  constants = {
    start512: pairs(squareRoots.slice(0, 8)),
    start384: pairs(squareRoots.slice(8)),
    start256: Int32Array.from(squareRoots.slice(0, 8), high),
    roundHigh: Int32Array.from(cubeRoots, high),
    roundLow: Int32Array.from(cubeRoots, low),
  };
  return constants;
}

/** SHA-256. */
export const sha256: Hash = (data) => {
  const { start256, roundHigh } = sha2Constants();
  const message = padded(data, 64);
  const state = start256.slice();
  for (let block = 0; block < message.byteLength; block += 64) {
    for (let t = 0; t < 16; t++) w[t] = message.getInt32(block + t * 4);
    for (let t = 16; t < 64; t++) {
      const x = w[t - 15];
      const y = w[t - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let t = 0; t < 64; t++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + s1 + ((e & f) ^ (~e & g)) + roundHigh[t] + w[t]) | 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((value, index) => (state[index] += value));
  }
  return digestOf(state, 8);
};

const TWO_POW_32 = 0x1_0000_0000;

/** What a sum of unsigned 32-bit halves carries into the halves above. */
function carry(sum: number): number {
  return (sum / TWO_POW_32) | 0;
}

/**
 * SHA-512 and SHA-384 differ only in their starting values and in how much of the result is
 * kept. Each 64-bit word is a pair of 32-bit halves, high then low, since JavaScript has no
 * fast 64-bit integer.
 */
function sha512Family(data: Uint8Array, start: Int32Array, words: number): Uint8Array<ArrayBuffer> {
  const { roundHigh, roundLow } = sha2Constants();
  const message = padded(data, 128);
  const state = start.slice();

  for (let block = 0; block < message.byteLength; block += 128) {
    for (let t = 0; t < 16; t++) {
      wh[t] = message.getInt32(block + t * 8);
      wl[t] = message.getInt32(block + t * 8 + 4);
    }
    for (let t = 16; t < 80; t++) {
      const xh = wh[t - 15];
      const xl = wl[t - 15];
      const yh = wh[t - 2];
      const yl = wl[t - 2];
      // s0 = rotr 1 ^ rotr 8 ^ shr 7; s1 = rotr 19 ^ rotr 61 ^ shr 6
      const s0h = ((xh >>> 1) | (xl << 31)) ^ ((xh >>> 8) | (xl << 24)) ^ (xh >>> 7);
      const s0l = ((xl >>> 1) | (xh << 31)) ^ ((xl >>> 8) | (xh << 24)) ^ ((xl >>> 7) | (xh << 25));
      const s1h = ((yh >>> 19) | (yl << 13)) ^ ((yl >>> 29) | (yh << 3)) ^ (yh >>> 6);
      const s1l = ((yl >>> 19) | (yh << 13)) ^ ((yh >>> 29) | (yl << 3)) ^ ((yl >>> 6) | (yh << 26));
      const sum = (wl[t - 16] >>> 0) + (s0l >>> 0) + (wl[t - 7] >>> 0) + (s1l >>> 0);
      wl[t] = sum;
      wh[t] = wh[t - 16] + s0h + wh[t - 7] + s1h + carry(sum);
    }

    let [ah, al, bh, bl, ch, cl, dh, dl, eh, el, fh, fl, gh, gl, hh, hl] = state;
    for (let t = 0; t < 80; t++) {
      // S1 = rotr 14 ^ rotr 18 ^ rotr 41; S0 = rotr 28 ^ rotr 34 ^ rotr 39
      const s1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const s1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      const choiceLow = (el & fl) ^ (~el & gl);
      const t1Sum = (hl >>> 0) + (s1l >>> 0) + (choiceLow >>> 0) + (roundLow[t] >>> 0) + (wl[t] >>> 0);
      const t1l = t1Sum | 0;
      const t1h = (hh + s1h + ((eh & fh) ^ (~eh & gh)) + roundHigh[t] + wh[t] + carry(t1Sum)) | 0;

      const s0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const s0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      const majorityLow = (al & bl) ^ (al & cl) ^ (bl & cl);
      const t2Sum = (s0l >>> 0) + (majorityLow >>> 0);
      const t2h = (s0h + ((ah & bh) ^ (ah & ch) ^ (bh & ch)) + carry(t2Sum)) | 0;

      hh = gh;
      hl = gl;
      gh = fh;
      gl = fl;
      fh = eh;
      fl = el;
      const eSum = (dl >>> 0) + (t1l >>> 0);
      el = eSum | 0;
      eh = (dh + t1h + carry(eSum)) | 0;
      dh = ch;
      dl = cl;
      ch = bh;
      cl = bl;
      bh = ah;
      bl = al;
      const aSum = (t1l >>> 0) + ((t2Sum | 0) >>> 0);
      al = aSum | 0;
      ah = (t1h + t2h + carry(aSum)) | 0;
    }
    const worked = [ah, al, bh, bl, ch, cl, dh, dl, eh, el, fh, fl, gh, gl, hh, hl];
    for (let word = 0; word < 16; word += 2) {
      const sum = (state[word + 1] >>> 0) + (worked[word + 1] >>> 0);
      state[word + 1] = sum;
      state[word] = state[word] + worked[word] + carry(sum);
    }
  }
  return digestOf(state, words);
}

/** SHA-512, the hash of Access 2013 and later. */
export const sha512: Hash = (data) => sha512Family(data, sha2Constants().start512, 16);
/** SHA-384. */
export const sha384: Hash = (data) => sha512Family(data, sha2Constants().start384, 12);

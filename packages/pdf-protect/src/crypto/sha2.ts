function firstPrimes(count: number): number[] {
  const primes: number[] = [];
  for (let candidate = 2; primes.length < count; candidate++) {
    if (primes.every((prime) => candidate % prime !== 0)) primes.push(candidate);
  }
  return primes;
}

function integerRoot(value: bigint, degree: bigint): bigint {
  let root = 1n << (BigInt(value.toString(2).length) / degree + 1n);
  for (;;) {
    const next = ((degree - 1n) * root + value / root ** (degree - 1n)) / degree;
    if (next >= root) return root;
    root = next;
  }
}

/**
 * The first 64 bits of the fractional part of a prime's square or cube root. FIPS 180-4 defines
 * every SHA-2 constant this way, and the SHA-256 ones are the top halves of the SHA-512 ones, so
 * deriving them is shorter and harder to mistype than 104 literals.
 */
function rootFraction(prime: number, degree: bigint): bigint {
  return integerRoot(BigInt(prime) << (64n * degree), degree) & 0xffffffffffffffffn;
}

/** 64-bit values as pairs of 32-bit words, high word first. */
function toWords(values: bigint[]): Int32Array {
  const words = new Int32Array(values.length * 2);
  values.forEach((value, i) => {
    words[i * 2] = Number(value >> 32n);
    words[i * 2 + 1] = Number(value & 0xffffffffn);
  });
  return words;
}

const PRIMES = firstPrimes(80);
const ROUND_512 = toWords(PRIMES.map((prime) => rootFraction(prime, 3n)));
const INITIAL_512 = toWords(PRIMES.slice(0, 8).map((prime) => rootFraction(prime, 2n)));
const INITIAL_384 = toWords(PRIMES.slice(8, 16).map((prime) => rootFraction(prime, 2n)));
const ROUND_256 = ROUND_512.filter((_, i) => i % 2 === 0).subarray(0, 64);
const INITIAL_256 = INITIAL_512.filter((_, i) => i % 2 === 0);

// The message schedules. Hashing is synchronous, so one of each serves every call.
const SCHEDULE_256 = new Int32Array(64);
const SCHEDULE_512 = new Int32Array(160);

/** Appends the 1 bit, the zeros and the big-endian bit length that close a SHA-2 message. */
function pad(data: Uint8Array, blockSize: number): DataView {
  const paddedLength = Math.ceil((data.length + 1 + blockSize / 8) / blockSize) * blockSize;
  const padded = new Uint8Array(paddedLength);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(data.length / 0x20000000));
  view.setUint32(paddedLength - 4, data.length << 3);
  return view;
}

function toBytes(words: number[], length: number): Uint8Array {
  const digest = new Uint8Array(words.length * 4);
  const view = new DataView(digest.buffer);
  words.forEach((word, i) => view.setInt32(i * 4, word));
  return digest.subarray(0, length);
}

// The working variables below are plain locals on purpose: kept in a typed array or unpacked
// with destructuring, the same rounds run at less than half the speed.

export function sha256(data: Uint8Array): Uint8Array {
  const view = pad(data, 64);
  const w = SCHEDULE_256;
  let h0 = INITIAL_256[0];
  let h1 = INITIAL_256[1];
  let h2 = INITIAL_256[2];
  let h3 = INITIAL_256[3];
  let h4 = INITIAL_256[4];
  let h5 = INITIAL_256[5];
  let h6 = INITIAL_256[6];
  let h7 = INITIAL_256[7];
  for (let block = 0; block < view.byteLength; block += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getInt32(block + t * 4);
    for (let t = 16; t < 64; t++) {
      const x = w[t - 15];
      const y = w[t - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let t = 0; t < 64; t++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (((h + s1) | 0) + ((((e & f) ^ (~e & g)) + ROUND_256[t]) | 0) + w[t]) | 0;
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
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }
  return toBytes([h0, h1, h2, h3, h4, h5, h6, h7], 32);
}

/**
 * SHA-512 on pairs of 32-bit words (high, low), because JavaScript has no fast 64-bit integer.
 * The low halves are summed as doubles, at most five terms, so the sum stays exact and its
 * overflow into the high half is the sum divided by 2^32.
 */
function sha512Words(data: Uint8Array, initial: Int32Array): number[] {
  const view = pad(data, 128);
  const w = SCHEDULE_512;
  let h0h = initial[0];
  let h0l = initial[1];
  let h1h = initial[2];
  let h1l = initial[3];
  let h2h = initial[4];
  let h2l = initial[5];
  let h3h = initial[6];
  let h3l = initial[7];
  let h4h = initial[8];
  let h4l = initial[9];
  let h5h = initial[10];
  let h5l = initial[11];
  let h6h = initial[12];
  let h6l = initial[13];
  let h7h = initial[14];
  let h7l = initial[15];
  for (let block = 0; block < view.byteLength; block += 128) {
    for (let t = 0; t < 32; t++) w[t] = view.getInt32(block + t * 4);
    for (let t = 32; t < 160; t += 2) {
      const xh = w[t - 30];
      const xl = w[t - 29];
      const yh = w[t - 4];
      const yl = w[t - 3];
      const s0h = ((xh >>> 1) | (xl << 31)) ^ ((xh >>> 8) | (xl << 24)) ^ (xh >>> 7);
      const s0l = ((xl >>> 1) | (xh << 31)) ^ ((xl >>> 8) | (xh << 24)) ^ ((xl >>> 7) | (xh << 25));
      const s1h = ((yh >>> 19) | (yl << 13)) ^ ((yl >>> 29) | (yh << 3)) ^ (yh >>> 6);
      const s1l = ((yl >>> 19) | (yh << 13)) ^ ((yh >>> 29) | (yl << 3)) ^ ((yl >>> 6) | (yh << 26));
      const low = (w[t - 31] >>> 0) + (s0l >>> 0) + (w[t - 13] >>> 0) + (s1l >>> 0);
      w[t] = (w[t - 32] + s0h + w[t - 14] + s1h + ((low / 0x100000000) | 0)) | 0;
      w[t + 1] = low | 0;
    }

    let ah = h0h;
    let al = h0l;
    let bh = h1h;
    let bl = h1l;
    let ch = h2h;
    let cl = h2l;
    let dh = h3h;
    let dl = h3l;
    let eh = h4h;
    let el = h4l;
    let fh = h5h;
    let fl = h5l;
    let gh = h6h;
    let gl = h6l;
    let hh = h7h;
    let hl = h7l;
    for (let t = 0; t < 160; t += 2) {
      const s1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const s1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      const choiceH = (eh & fh) ^ (~eh & gh);
      const choiceL = (el & fl) ^ (~el & gl);
      const t1Low = (hl >>> 0) + (s1l >>> 0) + (choiceL >>> 0) + (ROUND_512[t + 1] >>> 0) + (w[t + 1] >>> 0);
      const t1h = (hh + s1h + choiceH + ROUND_512[t] + w[t] + ((t1Low / 0x100000000) | 0)) | 0;
      const t1l = t1Low | 0;

      const s0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const s0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      const majorityH = (ah & bh) ^ (ah & ch) ^ (bh & ch);
      const majorityL = (al & bl) ^ (al & cl) ^ (bl & cl);
      const t2Low = (s0l >>> 0) + (majorityL >>> 0);
      const t2h = (s0h + majorityH + ((t2Low / 0x100000000) | 0)) | 0;

      hh = gh;
      hl = gl;
      gh = fh;
      gl = fl;
      fh = eh;
      fl = el;
      const eLow = (dl >>> 0) + (t1l >>> 0);
      eh = (dh + t1h + ((eLow / 0x100000000) | 0)) | 0;
      el = eLow | 0;
      dh = ch;
      dl = cl;
      ch = bh;
      cl = bl;
      bh = ah;
      bl = al;
      const aLow = (t1l >>> 0) + (t2Low >>> 0);
      ah = (t1h + t2h + ((aLow / 0x100000000) | 0)) | 0;
      al = aLow | 0;
    }

    let low = (h0l >>> 0) + (al >>> 0);
    h0h = (h0h + ah + ((low / 0x100000000) | 0)) | 0;
    h0l = low | 0;
    low = (h1l >>> 0) + (bl >>> 0);
    h1h = (h1h + bh + ((low / 0x100000000) | 0)) | 0;
    h1l = low | 0;
    low = (h2l >>> 0) + (cl >>> 0);
    h2h = (h2h + ch + ((low / 0x100000000) | 0)) | 0;
    h2l = low | 0;
    low = (h3l >>> 0) + (dl >>> 0);
    h3h = (h3h + dh + ((low / 0x100000000) | 0)) | 0;
    h3l = low | 0;
    low = (h4l >>> 0) + (el >>> 0);
    h4h = (h4h + eh + ((low / 0x100000000) | 0)) | 0;
    h4l = low | 0;
    low = (h5l >>> 0) + (fl >>> 0);
    h5h = (h5h + fh + ((low / 0x100000000) | 0)) | 0;
    h5l = low | 0;
    low = (h6l >>> 0) + (gl >>> 0);
    h6h = (h6h + gh + ((low / 0x100000000) | 0)) | 0;
    h6l = low | 0;
    low = (h7l >>> 0) + (hl >>> 0);
    h7h = (h7h + hh + ((low / 0x100000000) | 0)) | 0;
    h7l = low | 0;
  }
  return [h0h, h0l, h1h, h1l, h2h, h2l, h3h, h3l, h4h, h4l, h5h, h5l, h6h, h6l, h7h, h7l];
}

export function sha384(data: Uint8Array): Uint8Array {
  return toBytes(sha512Words(data, INITIAL_384), 48);
}

export function sha512(data: Uint8Array): Uint8Array {
  return toBytes(sha512Words(data, INITIAL_512), 64);
}

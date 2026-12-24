import { StructureError } from './structure-error';

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193,
  12289, 16385, 24577,
];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
/** A cross-reference or object stream this large is an attack, not a document. */
const MAX_OUTPUT = 1 << 29;

/** A canonical Huffman code: how many codes have each length, and the symbols in code order. */
interface HuffmanCode {
  counts: Uint16Array;
  symbols: Uint16Array;
}

function huffmanCode(lengths: ArrayLike<number>): HuffmanCode {
  const counts = new Uint16Array(16);
  for (let symbol = 0; symbol < lengths.length; symbol++) counts[lengths[symbol]]++;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let length = 1; length < 15; length++) offsets[length + 1] = offsets[length] + counts[length];
  const symbols = new Uint16Array(lengths.length);
  for (let symbol = 0; symbol < lengths.length; symbol++) {
    if (lengths[symbol] !== 0) symbols[offsets[lengths[symbol]]++] = symbol;
  }
  return { counts, symbols };
}

const FIXED_LITERALS = huffmanCode(
  Array.from({ length: 288 }, (_, symbol) => (symbol < 144 ? 8 : symbol < 256 ? 9 : symbol < 280 ? 7 : 8)),
);
const FIXED_DISTANCES = huffmanCode(new Array<number>(30).fill(5));

/**
 * Decompresses zlib data (RFC 1950 and 1951), which is what /FlateDecode holds. Only the small
 * streams that describe the file's structure pass through here, so it favours brevity over speed.
 * The trailing checksum is not verified: producers get it wrong and readers do not care.
 */
export function inflate(data: Uint8Array): Uint8Array {
  if (data.length < 2 || (data[0] & 0x0f) !== 8 || (data[1] & 0x20) !== 0) {
    throw new StructureError('a compressed stream does not start with a zlib header');
  }
  let position = 2;
  let bitBuffer = 0;
  let bitCount = 0;
  let output = new Uint8Array(Math.max(1024, data.length * 4));
  let length = 0;

  const bits = (count: number): number => {
    while (bitCount < count) {
      if (position >= data.length) throw new StructureError('a compressed stream ends early');
      bitBuffer |= data[position++] << bitCount;
      bitCount += 8;
    }
    const value = bitBuffer & ((1 << count) - 1);
    bitBuffer >>>= count;
    bitCount -= count;
    return value;
  };

  const symbol = (code: HuffmanCode): number => {
    let value = 0;
    let first = 0;
    let index = 0;
    for (let size = 1; size < 16; size++) {
      value |= bits(1);
      const count = code.counts[size];
      if (value - count < first) return code.symbols[index + value - first];
      index += count;
      first = (first + count) << 1;
      value <<= 1;
    }
    throw new StructureError('a compressed stream holds an invalid code');
  };

  const reserve = (count: number): void => {
    if (length + count <= output.length) return;
    if (length + count > MAX_OUTPUT) throw new StructureError('a compressed stream expands beyond reason');
    const larger = new Uint8Array(Math.max(output.length * 2, length + count));
    larger.set(output.subarray(0, length));
    output = larger;
  };

  for (let final = false; !final; ) {
    final = bits(1) === 1;
    const type = bits(2);
    if (type === 0) {
      bitBuffer = 0;
      bitCount = 0;
      if (position + 4 > data.length) throw new StructureError('a compressed stream ends early');
      const count = data[position] | (data[position + 1] << 8);
      position += 4;
      if (position + count > data.length) throw new StructureError('a compressed stream ends early');
      reserve(count);
      output.set(data.subarray(position, position + count), length);
      length += count;
      position += count;
      continue;
    }
    if (type === 3) throw new StructureError('a compressed stream holds an invalid block');

    let literals = FIXED_LITERALS;
    let distances = FIXED_DISTANCES;
    if (type === 2) {
      const literalCount = bits(5) + 257;
      const distanceCount = bits(5) + 1;
      const codeLengthCount = bits(4) + 4;
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < codeLengthCount; i++) codeLengths[CODE_LENGTH_ORDER[i]] = bits(3);
      const lengthCode = huffmanCode(codeLengths);
      const lengths = new Uint8Array(literalCount + distanceCount);
      for (let i = 0; i < lengths.length; ) {
        const code = symbol(lengthCode);
        if (code < 16) {
          lengths[i++] = code;
          continue;
        }
        if (code === 16 && i === 0) throw new StructureError('a compressed stream holds an invalid code');
        const repeated = code === 16 ? lengths[i - 1] : 0;
        const times = code === 16 ? 3 + bits(2) : code === 17 ? 3 + bits(3) : 11 + bits(7);
        if (i + times > lengths.length) throw new StructureError('a compressed stream holds an invalid code');
        lengths.fill(repeated, i, i + times);
        i += times;
      }
      literals = huffmanCode(lengths.subarray(0, literalCount));
      distances = huffmanCode(lengths.subarray(literalCount));
    }

    for (;;) {
      const code = symbol(literals);
      if (code === 256) break;
      if (code < 256) {
        reserve(1);
        output[length++] = code;
        continue;
      }
      if (code > 285) throw new StructureError('a compressed stream holds an invalid code');
      const count = LENGTH_BASE[code - 257] + bits(LENGTH_EXTRA[code - 257]);
      const distanceCode = symbol(distances);
      if (distanceCode > 29) throw new StructureError('a compressed stream holds an invalid code');
      const distance = DISTANCE_BASE[distanceCode] + bits(DISTANCE_EXTRA[distanceCode]);
      if (distance > length) throw new StructureError('a compressed stream refers before its start');
      reserve(count);
      // Byte by byte, because the source may overlap what is being written (a run).
      for (let i = 0; i < count; i++, length++) output[length] = output[length - distance];
    }
  }
  return output.subarray(0, length);
}

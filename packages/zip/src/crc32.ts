import type { Crc32 } from './api';

/**
 * Slicing-by-8 tables: row k holds, for each byte value, the CRC of that byte followed by k zero
 * bytes. Eight bytes are then folded per step, several times faster than one, which matters when
 * a checksum has to run over gigabytes.
 */
const TABLES = buildTables();

function buildTables(): Int32Array {
  const tables = new Int32Array(8 * 256);
  for (let value = 0; value < 256; value++) {
    let crc = value;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    tables[value] = crc;
  }
  for (let value = 0; value < 256; value++) {
    let crc = tables[value];
    for (let row = 1; row < 8; row++) {
      crc = tables[crc & 0xff] ^ (crc >>> 8);
      tables[row * 256 + value] = crc;
    }
  }
  return tables;
}

/** CRC-32 (IEEE 802.3, the checksum of ZIP, gzip and PNG) of `bytes`, continuing from `seed` when given. */
export const crc32: Crc32 = (bytes, seed = 0) => {
  let crc = ~seed;
  let at = 0;
  for (const wordEnd = bytes.length - 7; at < wordEnd; at += 8) {
    const low = crc ^ (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24));
    crc =
      TABLES[0x700 + (low & 0xff)] ^
      TABLES[0x600 + ((low >>> 8) & 0xff)] ^
      TABLES[0x500 + ((low >>> 16) & 0xff)] ^
      TABLES[0x400 + (low >>> 24)] ^
      TABLES[0x300 + bytes[at + 4]] ^
      TABLES[0x200 + bytes[at + 5]] ^
      TABLES[0x100 + bytes[at + 6]] ^
      TABLES[bytes[at + 7]];
  }
  for (; at < bytes.length; at++) crc = TABLES[(crc ^ bytes[at]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
};

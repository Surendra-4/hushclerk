/*
 * Outlook stores a message's RTF body compressed ([MS-OXRTFCP]): a 16-byte header, then LZ77
 * tokens against a 4096-byte dictionary that starts out filled with common RTF.
 */
const HEADER_SIZE = 16;
const COMPRESSED = 0x75465a4c; // "LZFu"
const UNCOMPRESSED = 0x414c454d; // "MELA"
const DICTIONARY_SIZE = 4096;

const INITIAL_DICTIONARY =
  '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript ' +
  '\\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par ' +
  '\\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';

/**
 * The RTF document inside a PidTagRtfCompressed value; null when the value is not one.
 * The checksum is not verified: a body that still decompresses is worth more than none.
 */
export function decompressRtf(value: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> | null {
  if (value.length < HEADER_SIZE) return null;
  const header = new DataView(value.buffer, value.byteOffset, value.byteLength);
  // The compressed size counts everything after itself.
  const end = Math.min(value.length, header.getUint32(0, true) + 4);
  const rawSize = header.getUint32(4, true);
  const type = header.getUint32(8, true);
  if (type === UNCOMPRESSED) return value.subarray(HEADER_SIZE, Math.min(end, HEADER_SIZE + rawSize));
  if (type !== COMPRESSED) return null;

  const dictionary = new Uint8Array(DICTIONARY_SIZE);
  for (let index = 0; index < INITIAL_DICTIONARY.length; index++) {
    dictionary[index] = INITIAL_DICTIONARY.charCodeAt(index);
  }
  let write = INITIAL_DICTIONARY.length;

  // The header's size is not trusted to allocate by: a file can claim gigabytes.
  const out = new Uint8Array(Math.min(rawSize, (end - HEADER_SIZE) * 9));
  let produced = 0;
  const emit = (byte: number): void => {
    if (produced < out.length) out[produced++] = byte;
    dictionary[write] = byte;
    write = (write + 1) % DICTIONARY_SIZE;
  };

  let at = HEADER_SIZE;
  while (at < end) {
    const control = value[at++];
    for (let bit = 0; bit < 8 && at < end; bit++) {
      if ((control & (1 << bit)) === 0) {
        emit(value[at++]);
        continue;
      }
      if (at + 1 >= end) return out.subarray(0, produced);
      // A reference: twelve bits of dictionary offset, four bits of length (less two).
      const offset = (value[at] << 4) | (value[at + 1] >> 4);
      const length = (value[at + 1] & 0x0f) + 2;
      at += 2;
      // A reference to the write position itself marks the end.
      if (offset === write) return out.subarray(0, produced);
      for (let index = 0; index < length; index++) emit(dictionary[(offset + index) % DICTIONARY_SIZE]);
    }
  }
  return out.subarray(0, produced);
}

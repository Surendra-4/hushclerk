import { deflateSync } from 'fflate';
import { feed, pieces, streamToBlob, type NextPiece } from './blob-stream';
import { unshared } from './bytes';

/**
 * From this size up the platform's compressor does the work. It is about twice as fast as the
 * script one, but setting up its streams costs more than deflating a small input outright.
 */
const NATIVE_FROM = 1024 * 1024;

/**
 * How much the platform's compressor is handed at a time. It is also how much of a Blob being
 * deflated is in memory at once.
 */
const PIECE = 4 * 1024 * 1024;

async function deflatePieces(next: NextPiece): Promise<Blob> {
  const compressor = new CompressionStream('deflate-raw');
  const [deflated] = await Promise.all([streamToBlob(compressor.readable), feed(compressor.writable, next)]);
  return deflated;
}

/**
 * Raw deflate at level 6: the default of zlib, so of nearly every ZIP writer, and of the
 * platform's CompressionStream. A large input comes back as a Blob, out of script memory.
 */
export async function deflate(bytes: Uint8Array): Promise<Blob | Uint8Array<ArrayBuffer>> {
  if (bytes.length < NATIVE_FROM) return deflateSync(bytes, { level: 6 });
  const input = unshared(bytes);
  let at = 0;
  return deflatePieces(() => (at < input.length ? input.subarray(at, (at += PIECE)) : undefined));
}

/**
 * Deflates a Blob of any size without holding it: it is read a piece at a time, as fast as the
 * compressor takes it. `inspect` sees each piece of the uncompressed data on its way in.
 */
export async function deflateBlob(blob: Blob, inspect: (piece: Uint8Array) => void): Promise<Blob> {
  const read = pieces(blob, PIECE);
  return deflatePieces(async () => {
    const piece = await read();
    if (piece !== undefined) inspect(piece);
    return piece;
  });
}

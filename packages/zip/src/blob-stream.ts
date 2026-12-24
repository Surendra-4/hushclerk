import { BlobAssembler } from './blob-parts';
import { readBytes } from './bytes';

/** A Blob is read this much at a time, however small the pieces it is handed out in. */
const READ = 4 * 1024 * 1024;

/** Hands out the next piece of some data, or undefined when it is finished. */
export type NextPiece = () => Uint8Array<ArrayBuffer> | undefined | Promise<Uint8Array<ArrayBuffer> | undefined>;

/** Hands out `blob` in order, at most `size` bytes at a time, holding no more than one read of it. */
export function pieces(blob: Blob, size: number): NextPiece {
  let held = new Uint8Array(0);
  let heldAt = 0;
  let position = 0;
  return async () => {
    if (heldAt >= held.length) {
      if (position >= blob.size) return undefined;
      held = await readBytes(blob, position, READ);
      heldAt = 0;
      position += READ;
    }
    return held.subarray(heldAt, (heldAt += size));
  };
}

/**
 * Writes data to a compression or decompression stream, asking for each piece only once the
 * stream is ready to take it. A Blob's own stream is not piped in for this: Node reads the whole
 * Blob ahead of the consumer, which doubles the memory a large input needs.
 */
export async function feed(writable: WritableStream<BufferSource>, next: NextPiece): Promise<void> {
  const writer = writable.getWriter();
  try {
    for (;;) {
      await writer.ready;
      const piece = await next();
      if (piece === undefined) break;
      await writer.write(piece);
    }
    await writer.close();
  } catch (error) {
    // Fails the readable side as well, so that whoever drains it stops waiting.
    await writer.abort(error).catch(() => undefined);
    throw error;
  }
}

/** A pass-through stream that shows each chunk to `inspect`, which may throw to fail the stream. */
export function tap(
  inspect: (chunk: Uint8Array) => void,
): TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>> {
  return new TransformStream({
    transform(chunk, controller) {
      inspect(chunk);
      controller.enqueue(chunk);
    },
  });
}

/** Drains `stream` into a Blob, holding no more than a few megabytes of it in script memory at a time. */
export async function streamToBlob(stream: ReadableStream<Uint8Array>, type = ''): Promise<Blob> {
  const reader = stream.getReader();
  const output = new BlobAssembler();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    output.addBytes(value);
  }
  return output.toBlob(type);
}

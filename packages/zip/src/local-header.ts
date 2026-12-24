import type { ZipEntry } from './api';
import { readBytes, u16, u32 } from './bytes';
import type { Member } from './directory';
import { LOCAL_SIGNATURE, LOCAL_SIZE } from './format';
import { ZipError } from './zip-error';

/**
 * Local headers no further apart than this are fetched with one read. A read costs a round trip
 * of milliseconds whatever its size, so taking in up to a megabyte between two headers is cheaper
 * than a second read.
 */
const WINDOW = 1024 * 1024;
const PARALLEL_READS = 8;

/**
 * Distance from the local header at `bytes[at]` to the entry's data. The name and extra lengths
 * are taken from the local header itself: its extra field is often a different length from the
 * one in the central directory.
 */
export function dataDistance(bytes: Uint8Array, at: number, entry: ZipEntry): number {
  if (at + LOCAL_SIZE > bytes.length) {
    throw new ZipError('truncated', `The archive ends before ${entry.name}`);
  }
  if (u32(bytes, at) !== LOCAL_SIGNATURE) {
    throw new ZipError('bad-crc', `${entry.name} is damaged: its header is not where the directory points`);
  }
  return LOCAL_SIZE + u16(bytes, at + 26) + u16(bytes, at + 28);
}

/**
 * Where the data of each member starts in `source`, in the order given. One read per local header
 * would mean one await per entry, which is slow for archives with tens of thousands of them, so
 * headers that lie close together are fetched as one slice and several slices at a time.
 */
export async function locateData(source: Blob, members: readonly Member[]): Promise<number[]> {
  const byOffset = members.map((_, index) => index).sort((a, b) => members[a].offset - members[b].offset);
  const spans: { start: number; end: number; indices: number[] }[] = [];
  for (const index of byOffset) {
    const start = members[index].offset;
    const last = spans[spans.length - 1];
    if (last !== undefined && start + LOCAL_SIZE - last.start <= WINDOW) {
      last.end = start + LOCAL_SIZE;
      last.indices.push(index);
    } else {
      spans.push({ start, end: start + LOCAL_SIZE, indices: [index] });
    }
  }

  const starts = new Array<number>(members.length);
  for (let first = 0; first < spans.length; first += PARALLEL_READS) {
    await Promise.all(
      spans.slice(first, first + PARALLEL_READS).map(async (span) => {
        const bytes = await readBytes(source, span.start, span.end - span.start);
        for (const index of span.indices) {
          const { entry, offset } = members[index];
          starts[index] = offset + dataDistance(bytes, offset - span.start, entry);
        }
      }),
    );
  }
  return starts;
}

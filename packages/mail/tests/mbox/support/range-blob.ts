/** Supplies the bytes `[start, end)` of a source that is not held in memory. */
export type RangeReader = (start: number, end: number) => Uint8Array<ArrayBuffer> | Promise<Uint8Array<ArrayBuffer>>;

/**
 * A Blob over bytes that are produced when they are read, for sources larger than 4 GiB.
 * A browser's File has no such limit, but Node's own Blob does: a file-backed one reports its
 * size modulo 4 GiB, and slicing any Blob at an offset past 4 GiB aborts the process.
 *
 * Only what a reader does with a large file is supported: `size`, `slice` and `arrayBuffer`.
 * Putting a RangeBlob into `new Blob([...])` does not carry its bytes along.
 */
export class RangeBlob extends Blob {
  private readonly read: RangeReader;
  private readonly start: number;
  private readonly end: number;

  constructor(read: RangeReader, start: number, end: number) {
    super([]);
    this.read = read;
    this.start = start;
    this.end = end;
  }

  override get size(): number {
    return this.end - this.start;
  }

  override slice(start = 0, end = this.size): Blob {
    const from = Math.min(Math.max(start, 0), this.size);
    const to = Math.min(Math.max(end, from), this.size);
    return new RangeBlob(this.read, this.start + from, this.start + to);
  }

  override async arrayBuffer(): Promise<ArrayBuffer> {
    const bytes = await this.read(this.start, this.end);
    // A reader may hand out a view of a buffer it reuses; a Blob's bytes are a buffer of their own size.
    return bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
  }
}

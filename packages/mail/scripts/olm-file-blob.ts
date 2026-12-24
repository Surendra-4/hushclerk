import type { FileHandle } from 'node:fs/promises';

const STREAM_CHUNK = 4 * 1024 * 1024;

/**
 * A stretch of an open file as a Blob, read only when asked for, like a File in a browser.
 *
 * Node has its own (fs.openAsBlob), but in Node 22 its slice takes 32-bit offsets and aborts the
 * process when given one past 4 GiB, which is where reading a large archive begins: at its end.
 */
export class FileBlob implements Blob {
  readonly size: number;
  readonly type: string;
  private readonly file: FileHandle;
  private readonly start: number;

  constructor(file: FileHandle, start: number, end: number, type = '') {
    this.file = file;
    this.start = start;
    this.size = end - start;
    this.type = type;
  }

  slice(start = 0, end = this.size, type = ''): Blob {
    // As in the File API: a negative position counts from the end, and both are clamped.
    const at = (position: number) => (position < 0 ? Math.max(this.size + position, 0) : Math.min(position, this.size));
    const from = this.start + at(start);
    return new FileBlob(this.file, from, Math.max(from, this.start + at(end)), type);
  }

  async bytes(): Promise<Uint8Array<ArrayBuffer>> {
    const bytes = new Uint8Array(this.size);
    for (let filled = 0; filled < this.size;) {
      const { bytesRead } = await this.file.read(bytes, filled, this.size - filled, this.start + filled);
      if (bytesRead === 0) throw new Error('The file became shorter while it was being read');
      filled += bytesRead;
    }
    return bytes;
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    return (await this.bytes()).buffer;
  }

  async text(): Promise<string> {
    return new TextDecoder().decode(await this.bytes());
  }

  stream(): ReadableStream<Uint8Array<ArrayBuffer>> {
    let at = 0;
    return new ReadableStream({
      pull: async (controller) => {
        if (at >= this.size) {
          controller.close();
          return;
        }
        const piece = this.slice(at, at + STREAM_CHUNK);
        at += piece.size;
        controller.enqueue(await piece.bytes());
      },
    });
  }
}

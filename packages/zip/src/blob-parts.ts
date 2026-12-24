import { unshared } from './bytes';

/** Loose bytes are joined and moved into a Blob each time this much has gathered. */
const GATHER = 4 * 1024 * 1024;

/**
 * Loose bytes in front of a Blob part stay a plain array below this size. A local header fits,
 * so an archive of Blob entries does not cost one more Blob for each of them.
 */
const KEEP_LOOSE_BELOW = 1024;

/**
 * Collects the parts of a large Blob in order. A browser pays a round trip and bookkeeping for
 * every Blob, so there should be few of them; but bytes outside a Blob sit in script memory, so
 * they must not pile up either. Blob parts are therefore kept by reference, and byte parts are
 * gathered, joined and moved into Blobs of a few megabytes.
 */
export class BlobAssembler {
  private readonly parts: (Blob | Uint8Array<ArrayBuffer>)[] = [];
  private loose: Uint8Array[] = [];
  private looseSize = 0;

  /** Appends bytes. They are referenced, and must not change, until they are joined or `toBlob` is called. */
  addBytes(bytes: Uint8Array): void {
    if (bytes.length >= GATHER) {
      // Large enough to be a Blob of its own, without a copy next to its neighbours first.
      this.addBlob(new Blob([unshared(bytes)]));
      return;
    }
    this.loose.push(bytes);
    this.looseSize += bytes.length;
    if (this.looseSize >= GATHER) this.settle(0);
  }

  addBlob(blob: Blob): void {
    this.settle(KEEP_LOOSE_BELOW);
    this.parts.push(blob);
  }

  toBlob(type: string): Blob {
    this.settle(Infinity);
    return new Blob(this.parts, { type });
  }

  /** Joins the loose bytes into one part, a Blob when there are at least `blobFrom` of them. */
  private settle(blobFrom: number): void {
    if (this.looseSize === 0) return;
    const joined = new Uint8Array(this.looseSize);
    let at = 0;
    for (const bytes of this.loose) {
      joined.set(bytes, at);
      at += bytes.length;
    }
    this.parts.push(this.looseSize >= blobFrom ? new Blob([joined]) : joined);
    this.loose = [];
    this.looseSize = 0;
  }
}

/**
 * Contract for @odt/zip.
 *
 * Archives are read from a Blob so that a browser File is never loaded whole: only the central
 * directory and the entries a caller asks for are pulled into memory. Everything runs in
 * browsers, Web Workers and Node 22.
 */

export type ZipErrorCode =
  | 'not-zip'
  | 'truncated'
  | 'encrypted'
  | 'unsupported-method'
  | 'bad-crc'
  | 'missing-entry';

export interface ZipEntry {
  /** Path as stored in the archive: forward slashes, no leading slash. */
  readonly name: string;
  readonly isDirectory: boolean;
  /** Uncompressed size in bytes. */
  readonly size: number;
  readonly compressedSize: number;
  readonly crc32: number;
  /** 0 = stored, 8 = deflate. Other methods can be carried over by `rewrite` but not read. */
  readonly method: number;
  readonly modified: Date;
  readonly encrypted: boolean;
}

export interface ZipArchive {
  /** Entries in central-directory order. */
  readonly entries: readonly ZipEntry[];
  get(name: string): ZipEntry | undefined;
  /** Uncompressed bytes of one entry, CRC-checked. */
  read(entry: ZipEntry | string): Promise<Uint8Array>;
  /** Entry content as a Blob. A stored entry comes back as a slice of the source, without copying. */
  blob(entry: ZipEntry | string, type?: string): Promise<Blob>;
  /**
   * A new archive with entries replaced (bytes), removed (null) or added (unknown names, appended).
   * Untouched entries are carried over as stored, never inflated or recompressed, in the same order
   * and with the same timestamps and compression method; large ones as slices of the source Blob.
   * A replaced entry keeps its place, name, timestamp and attributes, and is deflated when the
   * original was deflated and stored when it was stored. The result has the source Blob's `type`.
   * Rejects with `encrypted` if an encrypted entry would have to be carried over.
   */
  rewrite(changes: ReadonlyMap<string, Uint8Array | null>): Promise<Blob>;
}

export interface ZipInput {
  name: string;
  data: Blob | Uint8Array;
  modified?: Date;
  /** Deflate the data. Default false: stored as-is, which is right for already-compressed content. */
  compress?: boolean;
}

export interface CreateZipOptions {
  /** Called after each entry is added, with the number added so far. */
  onEntry?(count: number): void;
}

/** Opens an archive. Handles ZIP64, data descriptors, and UTF-8 or CP437 names. Rejects with ZipError. */
export type OpenZip = (source: Blob) => Promise<ZipArchive>;

/**
 * Builds an archive. The result is a Blob assembled from the inputs' own Blobs, so large inputs are
 * not copied into memory. Switches to ZIP64 when sizes or offsets need it.
 */
export type CreateZip = (
  inputs: Iterable<ZipInput> | AsyncIterable<ZipInput>,
  options?: CreateZipOptions,
) => Promise<Blob>;

/** CRC-32 (IEEE) of `bytes`, continuing from `seed` when given. */
export type Crc32 = (bytes: Uint8Array, seed?: number) => number;

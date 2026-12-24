import type { ZipArchive, ZipEntry } from '@odt/zip';
import { ATTACHMENTS_DIR } from './layout';

function percentDecoded(url: string): string | null {
  if (!url.includes('%')) return null;
  try {
    return decodeURIComponent(url);
  } catch {
    // A "%" that starts no escape: the path is not percent-encoded.
    return null;
  }
}

/**
 * Finds the archive entry an attachment's OPFAttachmentURL points to.
 *
 * In every archive this was checked against, the URL is the entry's exact name. The two are
 * written separately, though, and need not agree: other readers also try the URL percent-decoded,
 * a zip written on a Mac can hold names decomposed (NFD) where the XML has them composed (NFC),
 * and an archive that was unpacked and zipped again sits under another root.
 */
export class AttachmentLocator {
  private readonly archive: ZipArchive;
  private composed: Map<string, ZipEntry> | undefined;

  constructor(archive: ZipArchive) {
    this.archive = archive;
  }

  /** The entry holding the bytes of the attachment that the message at `messagePath` calls `url`. */
  find(url: string, messagePath: string): ZipEntry | undefined {
    if (url === '') return undefined;
    const decoded = percentDecoded(url);
    const spellings = decoded === null ? [url] : [url, decoded];
    // Outlook keeps a message's attachments in its own folder, under the name the URL ends in.
    const beside = `${messagePath.slice(0, messagePath.lastIndexOf('/') + 1)}${ATTACHMENTS_DIR}/`;
    const candidates = [
      ...spellings,
      ...spellings.map((spelling) => beside + spelling.slice(spelling.lastIndexOf('/') + 1)),
    ];
    for (const candidate of candidates) {
      const entry = this.archive.get(candidate);
      if (entry !== undefined && !entry.isDirectory) return entry;
    }
    const composed = this.composedNames();
    for (const candidate of candidates) {
      const entry = composed.get(candidate.normalize('NFC'));
      if (entry !== undefined) return entry;
    }
    return undefined;
  }

  /** Attachment entries by composed name. Built on the first miss: most archives never need it. */
  private composedNames(): Map<string, ZipEntry> {
    if (this.composed === undefined) {
      this.composed = new Map();
      for (const entry of this.archive.entries) {
        if (!entry.isDirectory && entry.name.includes(`/${ATTACHMENTS_DIR}/`)) {
          this.composed.set(entry.name.normalize('NFC'), entry);
        }
      }
    }
    return this.composed;
  }
}

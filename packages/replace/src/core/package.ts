import { decodeXml, encodeXml, parseXml } from '@odt/xml';
import { openZip, type ZipArchive } from '@odt/zip';
import type { FileIssue, OfficeKind } from '../types';
import type { PackageReader, Relationship } from './contract';
import { damaged, legacyFormat, notOfficeFile, passwordProtected, signed } from './issues';
import { canonicalNs, NS_OFFICE_RELATIONSHIPS } from './namespaces';

/** A PackageReader that can also write a part back the way it was stored. */
export interface OfficePackage extends PackageReader {
  /**
   * The zip entry a part name refers to. Part names compare without regard to case (ECMA-376
   * Part 2, part name equivalence), and a relationship may write one percent-encoded.
   */
  entryName(part: string): string | undefined;
  /** Encodes a part's edited XML in the encoding it was read in. */
  encode(part: string, xml: string): Uint8Array;
}

/** A file opened as an Office package; `issues` says why when it could not be. */
export type OpenedPackage =
  | { pkg: OfficePackage; kind: OfficeKind; issues: FileIssue[] }
  | { pkg: null; kind: null; issues: FileIssue[] };

/** How an old binary Office file starts. An encrypted modern file is wrapped in the same container. */
const COMPOUND_FILE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

const MODERN_EXTENSIONS: ReadonlyMap<string, OfficeKind> = new Map([
  ['docx', 'word'],
  ['docm', 'word'],
  ['dotx', 'word'],
  ['dotm', 'word'],
  ['pptx', 'powerpoint'],
  ['pptm', 'powerpoint'],
  ['ppsx', 'powerpoint'],
  ['ppsm', 'powerpoint'],
  ['potx', 'powerpoint'],
  ['potm', 'powerpoint'],
  ['xlsx', 'excel'],
  ['xlsm', 'excel'],
  ['xltx', 'excel'],
  ['xltm', 'excel'],
]);

/** Extensions of the formats this engine cannot read, each with the one to save the file under. */
const LEGACY_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ['doc', 'docx'],
  ['dot', 'dotx'],
  ['xls', 'xlsx'],
  ['xlt', 'xltx'],
  ['xlsb', 'xlsx'],
  ['ppt', 'pptx'],
  ['pps', 'ppsx'],
  ['pot', 'potx'],
]);

/** Content types of the main part of documents, templates, slideshows and their macro-enabled variants. */
const MAIN_PART_TYPES: ReadonlyMap<string, OfficeKind> = new Map([
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml', 'word'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml', 'word'],
  ['application/vnd.ms-word.document.macroEnabled.main+xml', 'word'],
  ['application/vnd.ms-word.template.macroEnabledTemplate.main+xml', 'word'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml', 'powerpoint'],
  ['application/vnd.openxmlformats-officedocument.presentationml.template.main+xml', 'powerpoint'],
  ['application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml', 'powerpoint'],
  ['application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml', 'powerpoint'],
  ['application/vnd.ms-powerpoint.template.macroEnabled.main+xml', 'powerpoint'],
  ['application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml', 'powerpoint'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', 'excel'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml', 'excel'],
  ['application/vnd.ms-excel.sheet.macroEnabled.main+xml', 'excel'],
  ['application/vnd.ms-excel.template.macroEnabled.main+xml', 'excel'],
]);

/** The main stream of each old binary format, with the extension the format goes by. */
const BINARY_STREAMS: ReadonlyMap<string, string> = new Map([
  ['WordDocument', 'doc'],
  ['Workbook', 'xls'],
  ['Book', 'xls'],
  ['PowerPoint Document', 'ppt'],
]);

/**
 * The stream that holds an encrypted modern file. Word 2007 writes a stub of a WordDocument stream
 * beside it, so this stream, where there is one, decides what the file is.
 */
const ENCRYPTED_PACKAGE = 'EncryptedPackage';

const OFFICE_DOCUMENT = `${NS_OFFICE_RELATIONSHIPS}/officeDocument`;

/** What follows the last dot of a name, in lower case. A name without one, such as "doc", has no extension. */
const extensionOf = (fileName: string): string => /\.([^.]*)$/.exec(fileName)?.[1].toLowerCase() ?? '';

/**
 * What the name alone says against a file: that it ends like one of the old formats. Undefined for
 * any other name. It needs no file, so a screen can give this reason at once; `scan` reads the file
 * and has the last word.
 */
export function legacyFormatIssue(fileName: string): FileIssue | undefined {
  const extension = extensionOf(fileName);
  const successor = LEGACY_EXTENSIONS.get(extension);
  if (successor === undefined) return undefined;
  return legacyFormat(extension, successor, MODERN_EXTENSIONS.get(successor) ?? null);
}

/**
 * Opens a file as a Word, PowerPoint or Excel package. A file that cannot be processed comes back
 * without a package and with the issue that says why; a warning (a signed file) comes with one.
 */
export async function openPackage(file: Blob, fileName: string): Promise<OpenedPackage> {
  const extension = extensionOf(fileName);
  const successor = LEGACY_EXTENSIONS.get(extension);
  // What the name promises, for wording a failure: the content decides the kind of a file that opens.
  const named = MODERN_EXTENSIONS.get(successor ?? extension) ?? null;
  const fail = (issue: FileIssue): OpenedPackage => ({ pkg: null, kind: null, issues: [issue] });
  const unreadable = (): FileIssue =>
    legacyFormatIssue(fileName) ?? (named === null ? notOfficeFile() : damaged(named));

  let archive: ZipArchive;
  try {
    if (await isCompoundFile(file)) {
      if (successor !== undefined || named === null) return fail(unreadable());
      // An old document under a new name is not locked: it has to be saved in the new format.
      const old = await binaryFormat(file);
      const modern = old === undefined ? undefined : LEGACY_EXTENSIONS.get(old);
      if (old === undefined || modern === undefined) return fail(passwordProtected(named));
      return fail(legacyFormat(old, modern, MODERN_EXTENSIONS.get(modern) ?? null));
    }
    archive = await openZip(file);
  } catch (error) {
    const code = errorCode(error);
    if (code === 'encrypted') return fail(passwordProtected(named));
    // Not a zip at all: an old format under an old name, a stranger, or the wreck of a document.
    return fail(code === 'not-zip' ? unreadable() : damaged(named));
  }

  const pkg = new Package(archive);
  if (pkg.entryName('[Content_Types].xml') === undefined) return fail(notOfficeFile());
  let kind: OfficeKind | undefined;
  try {
    await pkg.readContentTypes();
    const main = (await pkg.relationships('')).find((rel) => rel.type === OFFICE_DOCUMENT && !rel.external);
    const type = main === undefined ? undefined : pkg.contentType(main.target);
    kind = (type === undefined ? undefined : MAIN_PART_TYPES.get(type)) ?? MODERN_EXTENSIONS.get(extension);
  } catch {
    return fail(damaged(named));
  }
  // A package of another kind: a binary workbook (.xlsb) under its own name, or a stranger.
  if (kind === undefined) return fail(unreadable());
  const issues = pkg.parts.some((part) => part.toLowerCase().startsWith('_xmlsignatures/')) ? [signed()] : [];
  return { pkg, kind, issues };
}

async function isCompoundFile(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, COMPOUND_FILE_MAGIC.length).arrayBuffer());
  return head.length === COMPOUND_FILE_MAGIC.length && COMPOUND_FILE_MAGIC.every((byte, index) => head[index] === byte);
}

/**
 * The extension of the old binary format a compound file is in; undefined for an encrypted modern
 * file and for a file whose directory names none of the old formats' main streams. A directory
 * entry is 128 bytes long, lies on a 128-byte boundary and begins with the stream's name in UTF-16
 * ([MS-CFB] 2.6.1), so the entries are found without following the file's sector chains.
 */
async function binaryFormat(file: Blob): Promise<string | undefined> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let format: string | undefined;
  for (let entry = 512; entry + 128 <= bytes.length; entry += 128) {
    if (entryIsNamed(bytes, entry, ENCRYPTED_PACKAGE)) return undefined;
    for (const [name, extension] of BINARY_STREAMS) {
      if (format === undefined && entryIsNamed(bytes, entry, name)) format = extension;
    }
  }
  return format;
}

function entryIsNamed(bytes: Uint8Array, entry: number, name: string): boolean {
  // Bytes 64 and 65 hold the length of the name in bytes, its closing zero included.
  if (bytes[entry + 64] + bytes[entry + 65] * 256 !== (name.length + 1) * 2) return false;
  for (let at = 0; at < name.length; at++) {
    if (bytes[entry + at * 2] !== name.charCodeAt(at) || bytes[entry + at * 2 + 1] !== 0) return false;
  }
  return true;
}

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

class Package implements OfficePackage {
  readonly parts: readonly string[];
  /** Entry names by their lower-case form. */
  private readonly folded = new Map<string, string>();
  private readonly overrides = new Map<string, string>();
  private readonly defaults = new Map<string, string>();
  private readonly encodings = new Map<string, Parameters<typeof encodeXml>[1]>();
  private readonly relationshipsOf = new Map<string, Promise<Relationship[]>>();

  constructor(readonly archive: ZipArchive) {
    this.parts = archive.entries.filter((entry) => !entry.isDirectory).map((entry) => entry.name);
    for (const name of this.parts) {
      const folded = name.toLowerCase();
      if (!this.folded.has(folded)) this.folded.set(folded, name);
    }
  }

  async readContentTypes(): Promise<void> {
    const src = await this.xml('[Content_Types].xml');
    if (src === undefined) return;
    for (const node of parseXml(src).children) {
      const type = node.attrs.ContentType;
      if (type === undefined) continue;
      if (node.local === 'Override' && node.attrs.PartName !== undefined) {
        this.overrides.set(node.attrs.PartName.replace(/^\//, '').toLowerCase(), type);
      } else if (node.local === 'Default' && node.attrs.Extension !== undefined) {
        this.defaults.set(node.attrs.Extension.toLowerCase(), type);
      }
    }
  }

  entryName(part: string): string | undefined {
    const name = part.replace(/^\//, '');
    const entry = this.archive.get(name);
    if (entry !== undefined && !entry.isDirectory) return name;
    return this.folded.get(name.toLowerCase()) ?? this.folded.get(percentDecoded(name).toLowerCase());
  }

  contentType(part: string): string | undefined {
    const name = part.replace(/^\//, '').toLowerCase();
    return this.overrides.get(name) ?? this.defaults.get(name.slice(name.lastIndexOf('.') + 1));
  }

  async xml(part: string): Promise<string | undefined> {
    const name = this.entryName(part);
    if (name === undefined) return undefined;
    const { text, encoding, bom } = decodeXml(await this.archive.read(name));
    this.encodings.set(name, { encoding, bom });
    return text;
  }

  encode(part: string, xml: string): Uint8Array {
    const stored = this.encodings.get(this.entryName(part) ?? part);
    return encodeXml(xml, stored ?? { encoding: 'utf-8', bom: false });
  }

  async relationships(part: string): Promise<Relationship[]> {
    let read = this.relationshipsOf.get(part);
    if (read === undefined) {
      read = this.readRelationships(part);
      this.relationshipsOf.set(part, read);
    }
    // A copy, so that a caller sorting or filtering in place does not change what the next one gets.
    return [...(await read)];
  }

  private async readRelationships(part: string): Promise<Relationship[]> {
    const folder = part.slice(0, part.lastIndexOf('/') + 1);
    const src = await this.xml(`${folder}_rels/${part.slice(folder.length)}.rels`);
    if (src === undefined) return [];
    return parseXml(src)
      .children.filter((node) => node.local === 'Relationship')
      .map((node) => {
        const external = node.attrs.TargetMode === 'External';
        const target = node.attrs.Target ?? '';
        return {
          id: node.attrs.Id ?? '',
          // Strict files name the same relationships under another URI.
          type: canonicalNs(node.attrs.Type ?? ''),
          target: external ? target : this.resolve(folder, target),
          external,
        };
      });
  }

  /** The part an internal target names: a URI reference relative to the source part's folder, or to the root. */
  private resolve(folder: string, target: string): string {
    const segments: string[] = [];
    for (const segment of (target.startsWith('/') ? target : folder + target).split('/')) {
      if (segment === '..') segments.pop();
      else if (segment !== '' && segment !== '.') segments.push(segment);
    }
    const name = segments.join('/');
    return this.entryName(name) ?? name;
  }
}

function percentDecoded(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

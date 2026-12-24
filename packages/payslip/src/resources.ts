import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFRawStream } from 'pdf-lib';
import type { PDFObject, PDFPageLeaf } from 'pdf-lib';
import { contentNames } from './content-names';

const RESOURCES = PDFName.of('Resources');
const CONTENTS = PDFName.of('Contents');
const SUBTYPE = PDFName.of('Subtype');
const FONT = PDFName.of('Font');
const XOBJECT = PDFName.of('XObject');
const PATTERN = PDFName.of('Pattern');
const FORM = PDFName.of('Form');
const TYPE3 = PDFName.of('Type3');
const PATTERN_TYPE = PDFName.of('PatternType');

/** The parts of a resource dictionary whose entries content picks by name. */
const NAMED = new Set([FONT, XOBJECT, PATTERN, ...['ExtGState', 'ColorSpace', 'Shading', 'Properties'].map(PDFName.of)]);
/** PDF 32000-1, 8.6.5.6: a default colour space takes effect by being listed; no operator names it. */
const UNNAMED_USE = new Set(['DefaultGray', 'DefaultRGB', 'DefaultCMYK'].map(PDFName.of));

/** Streams whose own resources have been pruned already. A letterhead form is shared by every page. */
export type Pruned = Set<PDFRawStream>;

/**
 * Gives the page a resource dictionary of its own that lists only what its content uses.
 *
 * Many producers point every page at one dictionary naming every font and picture in the file.
 * Copying such a page would take all of it along: a payslip as large as the whole payroll, with
 * every other employee's pictures inside. A page whose content cannot be scanned with certainty
 * keeps its resources as they are.
 */
export function pruneResources(page: PDFPageLeaf, pruned: Pruned): void {
  const { context } = page;
  const resources = context.lookup(page.getInheritableAttribute(RESOURCES));
  if (!(resources instanceof PDFDict)) return;

  const contents = context.lookup(page.get(CONTENTS));
  const streams = contents instanceof PDFArray ? contents.asArray().map((part) => context.lookup(part)) : [contents];
  const content = decode(streams);
  const names = content === null ? null : namesUsed(content, resources);
  if (names !== null) page.set(RESOURCES, prune(resources, names, pruned));
}

/** The decoded content of the streams, one after the other; null when any of it cannot be decoded. */
function decode(streams: readonly (PDFObject | undefined)[]): Uint8Array | null {
  const parts: Uint8Array[] = [];
  for (const stream of streams) {
    if (stream === undefined) continue;
    if (!(stream instanceof PDFRawStream)) return null;
    try {
      parts.push(decodePDFRawStream(stream).decode());
    } catch {
      return null;
    }
  }
  // PDF 32000-1, 7.8.2: the streams of a page are read as one, split between tokens.
  const joined = new Uint8Array(parts.reduce((size, part) => size + part.length + 1, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    joined[at + part.length] = 0x0a;
    at += part.length + 1;
  }
  return joined;
}

/** A form or a tiling pattern: a stream that is itself content. */
function drawsContent(stream: PDFRawStream): boolean {
  return stream.dict.lookup(SUBTYPE) === FORM || stream.dict.has(PATTERN_TYPE);
}

/**
 * The names `content` uses out of `resources`, or null when that cannot be known. A form or
 * pattern with no resources of its own draws with the ones it is used under (PDF 32000-1,
 * 7.8.3), so what it names counts as well.
 */
function namesUsed(content: Uint8Array, resources: PDFDict): Set<PDFName> | null {
  const { context } = resources;
  const entry = (kind: PDFName, name: PDFName): PDFObject | undefined => {
    const entries = resources.lookup(kind);
    return entries instanceof PDFDict ? context.lookup(entries.get(name)) : undefined;
  };

  const names = new Set<PDFName>();
  const unread = [content];
  for (let next = unread.pop(); next !== undefined; next = unread.pop()) {
    const written = contentNames(next);
    if (written === null) return null;
    for (const name of [...written].map(PDFName.of)) {
      if (names.has(name)) continue;
      names.add(name);
      // The glyphs of a Type 3 font are content too, and one without resources borrows the page's.
      const font = entry(FONT, name);
      if (font instanceof PDFDict && font.lookup(SUBTYPE) === TYPE3 && !font.has(RESOURCES)) return null;
      for (const kind of [XOBJECT, PATTERN]) {
        const borrower = entry(kind, name);
        if (borrower instanceof PDFRawStream && drawsContent(borrower) && !borrower.dict.has(RESOURCES)) {
          const inner = decode([borrower]);
          if (inner === null) return null;
          unread.push(inner);
        }
      }
    }
  }
  return names;
}

/**
 * A copy of `resources` that lists only `names`. The forms and patterns it keeps get the same
 * treatment for their own resources.
 */
function prune(resources: PDFDict, names: ReadonlySet<PDFName>, pruned: Pruned): PDFDict {
  const { context } = resources;
  const result = PDFDict.withContext(context);
  for (const [kind, value] of resources.entries()) {
    const entries = NAMED.has(kind) ? context.lookup(value) : undefined;
    if (!(entries instanceof PDFDict)) {
      result.set(kind, value);
      continue;
    }
    const kept = PDFDict.withContext(context);
    for (const [name, target] of entries.entries()) {
      if (!names.has(name) && !UNNAMED_USE.has(name)) continue;
      kept.set(name, target);
      const stream = context.lookup(target);
      if (stream instanceof PDFRawStream) pruneOwnResources(stream, pruned);
    }
    result.set(kind, kept);
  }
  return result;
}

function pruneOwnResources(stream: PDFRawStream, pruned: Pruned): void {
  if (pruned.has(stream) || !drawsContent(stream)) return;
  pruned.add(stream);
  const own = stream.dict.lookup(RESOURCES);
  if (!(own instanceof PDFDict)) return;
  const content = decode([stream]);
  const names = content === null ? null : namesUsed(content, own);
  if (names !== null) stream.dict.set(RESOURCES, prune(own, names, pruned));
}

/**
 * Scans every XML part of Office files and compares what parseXml reads with what lxml reads.
 * Needs the project's Python environment.
 *
 *   npx tsx packages/xml/scripts/compare-office-files.ts FILE...
 *
 * For each part it also checks that both scanners tile the text and that decoding and encoding
 * gives back the original bytes; a part that fails either check counts as rejected, with the
 * reason. Both sides leave out a part over 32 MB; it shows up among the rejected as "too large".
 * Exits with status 1 when a part lxml accepts is rejected or read differently.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createNsScanner, createScanner, decodeXml, encodeXml, parseXml, XmlSyntaxError } from '../src/index';
import { canonical, digest } from '../tests/support/canonical';
import { isXmlPart, zipEntries, type ZipEntry } from '../tests/support/unzip';
import { isSingleReading, readWithLxml, type Reading } from './lxml';

type Form = 'digest' | 'text';

/**
 * A tree takes many times the memory of its document, so the largest parts are left out.
 * lxml-digest.py has the same limit.
 */
const MAX_TREE_BYTES = 32_000_000;
const TOO_LARGE: Reading = { error: 'too large to build a tree from' };

let xmlBytes = 0;

function read(bytes: Uint8Array, form: Form): Reading {
  if (bytes.length > MAX_TREE_BYTES) return TOO_LARGE;
  if (form === 'digest') xmlBytes += bytes.length;
  try {
    const decoded = decodeXml(bytes);
    if (Buffer.compare(encodeXml(decoded.text, decoded), bytes) !== 0) {
      return { error: 'encoding the decoded text does not give back the bytes' };
    }
    for (const create of [createScanner, createNsScanner]) {
      const scanner = create(decoded.text);
      let end = 0;
      while (scanner.next()) {
        if (scanner.start !== end) return { error: `tokens do not tile at offset ${end}` };
        end = scanner.end;
      }
      if (end !== decoded.text.length) return { error: `tokens stop at offset ${end}` };
    }
    const root = parseXml(decoded.text);
    return form === 'text' ? canonical(root) : digest(root);
  } catch (error) {
    if (error instanceof XmlSyntaxError) return { error: error.message };
    throw error;
  }
}

function readPart(entry: ZipEntry, form: Form): Reading {
  if (entry.size > MAX_TREE_BYTES) return TOO_LARGE;
  let bytes: Uint8Array;
  try {
    bytes = entry.read();
  } catch (error) {
    return { error: `unreadable zip entry: ${String(error)}` };
  }
  return read(bytes, form);
}

/** Our readings of a file, keyed the way `byPart` keys lxml's. */
function readFile(path: string, form: Form): Map<string, Reading> {
  const bytes = readFileSync(path);
  let entries: ZipEntry[];
  try {
    entries = zipEntries(bytes);
  } catch {
    // Not a zip: one XML document, which is how lxml-digest.py takes it too.
    return new Map([[path, read(bytes, form)]]);
  }
  return new Map(
    entries.filter((entry) => isXmlPart(entry.name)).map((entry) => [`${path} ${entry.name}`, readPart(entry, form)]),
  );
}

/** lxml's readings of files, one entry for each XML part. */
function byPart(paths: string[], form: Form): Map<string, Reading> {
  const readings = new Map<string, Reading>();
  for (const [path, reading] of Object.entries(readWithLxml(paths, form))) {
    if (isSingleReading(reading)) {
      readings.set(path, reading);
    } else {
      for (const [part, value] of Object.entries(reading)) readings.set(`${path} ${part}`, value);
    }
  }
  return readings;
}

function firstDifference(ours: string, theirs: string): string {
  const a = ours.split('\n');
  const b = theirs.split('\n');
  const line = a.findIndex((text, index) => text !== b[index]);
  return `line ${line + 1}: parseXml ${JSON.stringify(a[line])}, lxml ${JSON.stringify(b[line])}`;
}

const paths = process.argv.slice(2).map((path) => resolve(path));
const theirs = byPart(paths, 'digest');

let same = 0;
let parts = 0;
const bothReject: string[] = [];
const onlyLxmlRejects: string[] = [];
const wrong: string[] = [];
for (const path of paths) {
  for (const [part, ours] of readFile(path, 'digest')) {
    parts++;
    const lxml = theirs.get(part);
    if (lxml === undefined) {
      wrong.push(`${part}: lxml did not report this part`);
    } else if (typeof ours !== 'string') {
      if (typeof lxml === 'string') wrong.push(`${part}: REJECTED (${ours.error}), lxml accepts it`);
      else bothReject.push(`${part}: ${ours.error} / lxml: ${lxml.error}`);
    } else if (typeof lxml !== 'string') {
      onlyLxmlRejects.push(`${part}: ${lxml.error}`);
    } else if (ours === lxml) {
      same++;
    } else {
      const mine = readFile(path, 'text').get(part);
      const text = byPart([path], 'text').get(part);
      const difference =
        typeof mine === 'string' && typeof text === 'string' ? firstDifference(mine, text) : 'and gave no text';
      wrong.push(`${part}: READ DIFFERENTLY, ${difference}`);
    }
  }
}

console.log(`${paths.length} files, ${parts} XML parts, ${(xmlBytes / 1e6).toFixed(1)} MB of XML`);
console.log(`  both accept, same tree: ${same}`);
console.log(`  both reject:            ${bothReject.length}`);
for (const line of bothReject) console.log(`    ${line}`);
console.log(`  only lxml rejects:      ${onlyLxmlRejects.length}`);
for (const line of onlyLxmlRejects) console.log(`    ${line}`);
console.log(`  disagreements that should not happen: ${wrong.length}`);
for (const line of wrong) console.log(`    ${line}`);
if (wrong.length > 0) process.exitCode = 1;

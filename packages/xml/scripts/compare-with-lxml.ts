/**
 * Compares this package with lxml on generated documents. Needs the project's Python environment.
 *
 *   npx tsx packages/xml/scripts/compare-with-lxml.ts random  [count=2000] [first-seed=1]
 *   npx tsx packages/xml/scripts/compare-with-lxml.ts damaged [count=2000] [first-seed=1]
 *   npx tsx packages/xml/scripts/compare-with-lxml.ts escaped [count=2000] [first-seed=1]
 *   npx tsx packages/xml/scripts/compare-with-lxml.ts digests [count=300] > packages/xml/tests/fixtures/random-digests.json
 *
 * random   Well-formed documents, written as UTF-8 and UTF-16 with and without a byte-order mark.
 *          Both parsers must accept every one and read the same tree.
 * damaged  The same documents with a few characters changed. Whatever lxml accepts, parseXml must
 *          accept and read the same way. The reverse does not hold: the scanner lets some errors
 *          pass on purpose, and the summary counts those by lxml's message.
 * escaped  Random text written with escapeText and escapeAttr. lxml must read back exactly the
 *          text, less the characters XML cannot carry.
 * digests  Prints lxml's digest of randomDocument(seed, true) for each seed, for the committed test.
 *
 * Exits with status 1 when the two disagree in a way they should not.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  decodeXml,
  encodeXml,
  escapeAttr,
  escapeText,
  parseXml,
  XmlSyntaxError,
  type DecodedXml,
  type XmlNode,
} from '../src/index';
import { canonical, digest } from '../tests/support/canonical';
import { randomDocument } from '../tests/support/random-xml';
import { isSingleReading, readWithLxml, type Reading } from './lxml';

const [mode = 'random', countArgument = mode === 'digests' ? '300' : '2000', firstArgument = '1'] =
  process.argv.slice(2);
const count = Number(countArgument);
const first = Number(firstArgument);
const work = fileURLToPath(new URL(`../.tmp/compare-${mode}/`, import.meta.url));

const UTF8: Pick<DecodedXml, 'encoding' | 'bom'> = { encoding: 'utf-8', bom: false };
const ENCODINGS: Pick<DecodedXml, 'encoding' | 'bom'>[] = [
  UTF8,
  UTF8,
  { encoding: 'utf-8', bom: true },
  { encoding: 'utf-16le', bom: true },
  { encoding: 'utf-16be', bom: true },
  { encoding: 'utf-16le', bom: false },
  { encoding: 'utf-16be', bom: false },
];

const DAMAGE = [
  '<', '>', '&', '"', "'", '/', '=', ' ', ']', '-', '?', '!', ';', ':', 'x', '\n', '\r', '\t', ']]>',
  '--', '<!--', '-->', '<![CDATA[', '<?', '?>', '&#', '&lt;', '&#x41;', 'xmlns', '</', '/>', '<a>',
  '</a>', ' a="1"', ' xmlns:w=""', ' xmlns=""', '<?xml version="1.0"?>', '<!DOCTYPE a>', '\u0001',
  '\ufffe', '\u00a0', 'é', '<a', 'a:', ':a',
];

const TEXT_PIECES = [
  'a', 'B', '7', ' ', '  ', '\t', '\n', '\r', '\r\n', '&', '<', '>', '"', "'", ';', '#', '&amp;', '&#13;',
  '&lt;', ']]>', '--', 'é', '日本語', '😀', '\u00A0', '\u0085', '\u2028', '\uFEFF', '\uFFFD', '\u0000',
  '\u000B', '\u001F', '\u007F', '\uFFFE', '\uFFFF', '\uD83D', '\uDE00',
];

function generator(seed: number): (below: number) => number {
  let state = seed >>> 0;
  return (below) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * below);
  };
}

/** Changes a few characters of a document: insertions, deletions, replacements, a copy, a cut. */
function damage(src: string, seed: number): string {
  const int = generator(seed);
  let out = src;
  for (let edits = 1 + int(2); edits > 0; edits--) {
    const at = int(out.length + 1);
    const piece = DAMAGE[int(DAMAGE.length)];
    const roll = int(10);
    if (roll < 3) out = out.slice(0, at) + piece + out.slice(at);
    else if (roll < 5) out = out.slice(0, at) + out.slice(at + 1 + int(3));
    else if (roll < 7) out = out.slice(0, at) + piece + out.slice(at + 1);
    else if (roll < 8) out = out.slice(0, at) + out.slice(int(out.length), int(out.length)) + out.slice(at);
    else if (roll < 9) out = out.slice(0, at) + out.charAt(at + 1) + out.charAt(at) + out.slice(at + 2);
    else out = out.slice(0, at);
  }
  return out;
}

/** The bytes of a generated document in one of the encodings, with a declaration that fits it. */
function encoded(src: string, seed: number): Uint8Array {
  const like = ENCODINGS[seed % ENCODINGS.length];
  if (like.encoding === 'utf-8') return encodeXml(src, like);
  let text = src.replace(/^(<\?xml[^>]*encoding=["'])UTF-8/, '$1UTF-16');
  // Without a byte-order mark, only the declaration tells a reader the document is UTF-16.
  if (!like.bom && !text.startsWith('<?xml')) text = `<?xml version="1.0" encoding="UTF-16"?>${text}`;
  return encodeXml(text, like);
}

function randomText(seed: number): string {
  const int = generator(seed);
  let text = '';
  for (let pieces = int(12); pieces > 0; pieces--) text += TEXT_PIECES[int(TEXT_PIECES.length)];
  return text;
}

/** The characters of a string that XML 1.0 can carry. */
function carried(text: string): string {
  return Array.from(text)
    .filter((char) => /^[\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]$/u.test(char))
    .join('');
}

function parsed(bytes: Uint8Array): XmlNode | { error: string } {
  try {
    return parseXml(decodeXml(bytes).text);
  } catch (error) {
    if (error instanceof XmlSyntaxError) return { error: error.message };
    throw error;
  }
}

/** lxml's reading of each generated document, by seed. */
function lxml(seeds: number[], form: 'digest' | 'text' = 'digest'): Map<number, Reading> {
  const readings = readWithLxml(
    seeds.map((seed) => `${work}${seed}.xml`),
    form,
  );
  return new Map(
    seeds.map((seed) => {
      const reading = readings[`${work}${seed}.xml`];
      if (!isSingleReading(reading)) throw new Error(`lxml took document ${seed} for an archive`);
      return [seed, reading];
    }),
  );
}

/**
 * A reference to an entity no declaration defines is only a warning to lxml when the document has
 * a DOCTYPE that points outside itself, and lxml then reads it as nothing. parseXml leaves every
 * such reference as written. Without them the two readings must agree.
 */
function withoutEntityReferences(text: string): string {
  return text.replace(/&[^\s&;]+;/g, '');
}

/** lxml's message without the parts that differ from document to document. */
function messageClass(message: string): string {
  return message
    .replace(/, line \d+, column \d+.*$/, '')
    .replace(/\b(prefix|tag|attribute|Attribute|entity|Entity|PI|element|Element) '?[^\s',]+'?/g, '$1 X')
    .replace(/(for|on) \S+/g, '$1 X')
    .replace(/'[^']*'/g, "'X'")
    .replace(/[:!] .*$/, '')
    .replace(/\d+/g, 'N');
}

function show(bytes: Uint8Array): string {
  return JSON.stringify(new TextDecoder('latin1').decode(bytes.subarray(0, 500)));
}

function firstDifference(ours: string, theirs: string): string {
  const a = ours.split('\n');
  const b = theirs.split('\n');
  const line = a.findIndex((text, index) => text !== b[index]);
  return `line ${line + 1}: parseXml ${JSON.stringify(a[line])}, lxml ${JSON.stringify(b[line])}`;
}

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const seeds = Array.from({ length: count }, (_, index) => first + index);
const documents = new Map<number, Uint8Array>();
for (const seed of seeds) {
  let bytes: Uint8Array;
  if (mode === 'escaped') {
    const text = randomText(seed);
    bytes = encodeXml(`<a v="${escapeAttr(text)}">${escapeText(text)}</a>`, UTF8);
  } else {
    const { src } = randomDocument(seed, true);
    if (mode === 'digests') bytes = encodeXml(src, UTF8);
    else if (mode === 'damaged') bytes = encodeXml(damage(src, seed), ENCODINGS[seed % 3]);
    else bytes = encoded(src, seed);
  }
  documents.set(seed, bytes);
  writeFileSync(`${work}${seed}.xml`, bytes);
}
const theirs = lxml(seeds);

if (mode === 'digests') {
  console.log(JSON.stringify(Object.fromEntries(theirs), null, 1));
} else if (mode === 'escaped') {
  const wrong: string[] = [];
  for (const seed of seeds) {
    const text = carried(randomText(seed));
    const expected = digest({ name: 'a', local: 'a', ns: '', attrs: { v: text }, children: [], text });
    if (theirs.get(seed) !== expected) {
      wrong.push(`${seed}: ${JSON.stringify(randomText(seed))} gave ${JSON.stringify(theirs.get(seed))}`);
    }
  }
  console.log(`escaped: ${count} texts from seed ${first}`);
  console.log(`  lxml read back the text and the attribute value: ${count - wrong.length}`);
  console.log(`  it did not: ${wrong.length}`);
  for (const line of wrong.slice(0, 40)) console.log(`    ${line}`);
  if (wrong.length > 0) process.exitCode = 1;
} else {
  let same = 0;
  let bothReject = 0;
  let entitiesKept = 0;
  const wrong: string[] = [];
  const differing = new Map<number, XmlNode>();
  const lenient = new Map<string, { count: number; seed: number; example: Uint8Array }>();
  for (const [seed, bytes] of documents) {
    const ours = parsed(bytes);
    const reference = theirs.get(seed);
    if ('error' in ours) {
      if (typeof reference === 'string') wrong.push(`${seed} REJECTED (${ours.error}), lxml accepts it: ${show(bytes)}`);
      else bothReject++;
    } else if (typeof reference !== 'string') {
      const key = messageClass(reference?.error ?? 'no reading');
      const entry = lenient.get(key) ?? { count: 0, seed, example: bytes };
      entry.count++;
      if (bytes.length < entry.example.length) Object.assign(entry, { seed, example: bytes });
      lenient.set(key, entry);
    } else if (digest(ours) === reference) {
      same++;
    } else {
      differing.set(seed, ours);
    }
  }
  const texts = lxml([...differing.keys()], 'text');
  for (const [seed, ours] of differing) {
    const mine = canonical(ours);
    const text = texts.get(seed);
    if (typeof text !== 'string') wrong.push(`${seed} READ DIFFERENTLY, and lxml gives no text`);
    else if (withoutEntityReferences(mine) === withoutEntityReferences(text)) entitiesKept++;
    else wrong.push(`${seed} READ DIFFERENTLY, ${firstDifference(mine, text)}`);
  }

  console.log(`${mode}: ${count} documents from seed ${first}`);
  console.log(`  both accept, same tree:  ${same}`);
  console.log(`  both accept, same tree but for references to undeclared entities: ${entitiesKept}`);
  console.log(`  both reject:             ${bothReject}`);
  console.log(`  only lxml rejects:       ${[...lenient.values()].reduce((sum, entry) => sum + entry.count, 0)}`);
  for (const [key, entry] of [...lenient].sort((a, b) => b[1].count - a[1].count)) {
    console.log(`    ${String(entry.count).padStart(5)}  ${key}\n           seed ${entry.seed}: ${show(entry.example)}`);
  }
  console.log(`  disagreements that should not happen: ${wrong.length}`);
  for (const line of wrong.slice(0, 40)) console.log(`    ${line}`);
  if (wrong.length > 0 || (mode === 'random' && same !== count)) process.exitCode = 1;
}

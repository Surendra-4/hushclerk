import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createNsScanner, createScanner, decodeXml, encodeXml, parseXml } from '../src/index';
import { digest } from './support/canonical';
import { xmlParts } from './support/unzip';

/**
 * Word, PowerPoint and Excel files written by python-docx, python-pptx and openpyxl, and the same
 * files saved again by LibreOffice. scripts/make-office-files.py makes them; digests.json holds
 * what lxml reads from each of their XML parts (scripts/lxml-digest.py).
 */
const fixture = (name: string): URL => new URL(`./fixtures/office/${name}`, import.meta.url);

const digests = JSON.parse(readFileSync(fixture('digests.json'), 'utf8')) as Record<
  string,
  Record<string, string>
>;

describe.each(Object.keys(digests))('%s', (file) => {
  const parts = [...xmlParts(readFileSync(fixture(file)))];

  it('holds the XML parts lxml read', () => {
    expect(parts.map(([name]) => name).sort()).toEqual(Object.keys(digests[file]).sort());
  });

  it.each([
    ['createScanner', createScanner],
    ['createNsScanner', createNsScanner],
  ])('%s tiles every part', (_label, create) => {
    for (const [name, bytes] of parts) {
      const { text } = decodeXml(bytes);
      const scanner = create(text);
      let joined = '';
      let end = 0;
      while (scanner.next()) {
        if (scanner.start !== end) expect.fail(`${name}: a token starts at ${scanner.start}, the last ended at ${end}`);
        end = scanner.end;
        joined += text.slice(scanner.start, scanner.end);
      }
      expect(joined, name).toBe(text);
    }
  });

  it('decodes every part to text that encodes back to the same bytes', () => {
    for (const [name, bytes] of parts) {
      const decoded = decodeXml(bytes);
      expect(Buffer.compare(encodeXml(decoded.text, decoded), bytes), name).toBe(0);
    }
  });

  it('parseXml reads from every part what lxml reads', () => {
    for (const [name, bytes] of parts) {
      expect(digest(parseXml(decodeXml(bytes).text)), name).toBe(digests[file][name]);
    }
  });
});

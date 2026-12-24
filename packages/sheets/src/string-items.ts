import { createNsScanner, type NsScanner } from '@odt/xml';
import { decodeEscapes } from './cell-text';
import { isMainNs } from './ooxml-names';

/** Moves past the element the scanner has just opened. */
export function skipElement(scanner: NsScanner): void {
  const depth = scanner.depth;
  while (scanner.next()) {
    if (scanner.kind === 'close' && scanner.depth === depth) return;
  }
}

/** The character data of the element the scanner has just opened, moving past it. */
export function textContent(scanner: NsScanner): string {
  const depth = scanner.depth;
  let text = '';
  while (scanner.next()) {
    if (scanner.kind === 'close' && scanner.depth === depth) break;
    if (scanner.kind === 'text' || scanner.kind === 'cdata') text += scanner.text();
  }
  return text;
}

/**
 * The text of the string item (`si` in the shared-string table, `is` in a cell) the scanner has
 * just opened: plain text or the runs of rich text joined. Phonetic guides (`rPh`), which repeat
 * the text in another script, are left out.
 */
export function stringItemText(scanner: NsScanner): string {
  const depth = scanner.depth;
  let text = '';
  while (scanner.next()) {
    if (scanner.kind === 'close' && scanner.depth === depth) break;
    if (scanner.kind !== 'open' || !isMainNs(scanner.ns)) continue;
    if (scanner.local === 't') text += decodeEscapes(textContent(scanner));
    else if (scanner.local === 'rPh') skipElement(scanner);
  }
  return text;
}

/** The shared-string table: the text of each item, by index. */
export function readSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const scanner = createNsScanner(xml);
  while (scanner.next()) {
    if (scanner.local !== 'si' || !isMainNs(scanner.ns)) continue;
    if (scanner.kind === 'open') strings.push(stringItemText(scanner));
    else if (scanner.kind === 'empty') strings.push('');
  }
  return strings;
}

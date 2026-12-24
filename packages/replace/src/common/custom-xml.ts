import { createNsScanner } from '@odt/xml';
import type { PartSession } from '../core/contract';
import { addProperty } from './properties';

/**
 * Walks a custom XML data item: the text of every element that holds text and nothing else.
 * Word fills the address, phone and e-mail fields of a cover page from such an item, and
 * SharePoint keeps a library's columns in one. The vocabulary is anyone's, so the element name
 * is the only label there is.
 */
export function walkCustomXml(session: PartSession): void {
  const scanner = createNsScanner(session.src);
  /** The element last opened, while nothing but character data has followed its start tag. */
  let leaf: { name: string; start: number; text: string } | undefined;
  while (scanner.next()) {
    const kind = scanner.kind;
    if (kind === 'open') {
      leaf = { name: scanner.local, start: scanner.end, text: '' };
    } else if (kind === 'text' || kind === 'cdata') {
      if (leaf !== undefined) leaf.text += scanner.text();
    } else if (kind === 'close' || kind === 'empty') {
      if (kind === 'close' && leaf !== undefined && /\S/.test(leaf.text)) {
        addProperty(session, readableName(leaf.name), { start: leaf.start, end: scanner.start, text: leaf.text });
      }
      leaf = undefined;
    }
  }
}

/**
 * An element name as words: "CompanyAddress" reads "Company Address". SharePoint writes the
 * characters a name cannot hold as _xHHHH_, so "Client_x0020_Name" reads "Client Name".
 */
function readableName(local: string): string {
  const words = local
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_code, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/[\s_]+/g, ' ')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

import type { NsScanner, ParseXml, XmlNode } from './api';
import { isSpace } from './chars';
import { XmlSyntaxError } from './error';
import { createNsScanner } from './ns-scanner';

const BYTE_ORDER_MARK = 0xfeff;

function attributes(scanner: NsScanner): Record<string, string> {
  // No prototype, so that an attribute called "constructor" or "__proto__" is just another key.
  const attrs = Object.create(null) as Record<string, string>;
  for (const attr of scanner.attrs()) {
    if (attr.name in attrs) {
      throw new XmlSyntaxError(`Attribute ${attr.name} appears twice in <${scanner.name}>`, attr.start);
    }
    attrs[attr.name] = attr.value;
  }
  return attrs;
}

/** Outside the root element only white space is allowed, and a byte-order mark at the very start. */
function requireBlank(scanner: NsScanner): void {
  const src = scanner.src;
  if (scanner.kind === 'cdata') {
    throw new XmlSyntaxError('CDATA section outside the root element', scanner.start);
  }
  for (let i = scanner.start; i < scanner.end; i++) {
    const unit = src.charCodeAt(i);
    if (!isSpace(unit) && !(i === 0 && unit === BYTE_ORDER_MARK)) {
      throw new XmlSyntaxError('Text outside the root element', i);
    }
  }
}

/**
 * Parses a whole document into a tree of elements; comments, processing instructions and the
 * DOCTYPE are dropped. Meant for small parts such as relationships and content types: use a
 * scanner for anything large.
 *
 * `attrs` holds every attribute as written, namespace declarations included, and has no
 * prototype. Throws XmlSyntaxError unless the input is exactly one well-nested root element.
 */
export const parseXml: ParseXml = (src) => {
  const scanner = createNsScanner(src);
  const open: XmlNode[] = [];
  let root: XmlNode | undefined;
  let doctypes = 0;
  while (scanner.next()) {
    const kind = scanner.kind;
    const parent = open.at(-1);
    if (kind === 'open' || kind === 'empty') {
      const node: XmlNode = {
        name: scanner.name,
        local: scanner.local,
        ns: scanner.ns,
        attrs: attributes(scanner),
        children: [],
        text: '',
      };
      if (parent !== undefined) parent.children.push(node);
      else if (root === undefined) root = node;
      else throw new XmlSyntaxError('More than one root element', scanner.start);
      if (kind === 'open') open.push(node);
    } else if (kind === 'close') {
      open.pop();
    } else if (kind === 'text' || kind === 'cdata') {
      if (parent !== undefined) parent.text += scanner.text();
      else requireBlank(scanner);
    } else if (kind === 'doctype') {
      if (root !== undefined) {
        throw new XmlSyntaxError('DOCTYPE after the start of the root element', scanner.start);
      }
      if (++doctypes > 1) throw new XmlSyntaxError('More than one DOCTYPE', scanner.start);
    }
  }
  if (root === undefined) throw new XmlSyntaxError('No root element', src.length);
  return root;
};

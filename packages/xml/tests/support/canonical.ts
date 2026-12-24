import { createHash } from 'node:crypto';
import type { XmlNode } from '../../src/index';

const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/**
 * A text form of an element tree, the same one scripts/lxml-digest.py builds from lxml's tree
 * (the format is described there), so that the two parsers can be compared by digest.
 *
 * lxml reports attributes by namespace, not by prefix, so the prefixes parseXml keeps are resolved
 * here, from the tree's own xmlns attributes.
 */
export function canonical(root: XmlNode): string {
  const lines: string[] = [];
  const visit = (node: XmlNode, depth: number, outer: ReadonlyMap<string, string>): void => {
    const names = Object.keys(node.attrs);
    const scope = new Map(outer);
    for (const name of names) {
      if (name.startsWith('xmlns:')) scope.set(name.slice(6), node.attrs[name]);
    }
    lines.push(`S\t${node.ns}\t${node.local}\t${depth}`);
    const attributes = names
      .filter((name) => name !== 'xmlns' && !name.startsWith('xmlns:'))
      .map((name) => {
        const colon = name.indexOf(':');
        const ns = colon < 0 ? '' : (scope.get(name.slice(0, colon)) ?? '');
        return { key: `${ns}\t${name.slice(colon + 1)}`, value: node.attrs[name] };
      })
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    for (const { key, value } of attributes) lines.push(`A\t${key}\t${value}`);
    for (const child of node.children) visit(child, depth + 1, scope);
    lines.push(`T\t${node.text}`, 'E');
  };
  visit(root, 1, new Map([['xml', XML_NS]]));
  return `${lines.join('\n')}\n`;
}

/** SHA-256 of the canonical form, as lxml-digest.py prints it. */
export function digest(root: XmlNode): string {
  return createHash('sha256').update(canonical(root), 'utf8').digest('hex');
}

import { createNsScanner, escapeAttr } from '@odt/xml';
import type { PartSession } from '../core/contract';
import { NS_PACKAGE_RELATIONSHIPS } from '../core/namespaces';
import type { MatchLocation } from '../types';
import { addScope } from './scopes';

const LINK: MatchLocation = { kind: 'link', label: 'Link address' };

/**
 * Walks a relationships part: the address of every external hyperlink is a scope. Other external
 * targets (a linked picture, an attached template, another workbook) are files the document
 * depends on, not addresses a reader follows, and stay as they are.
 */
export function walkLinkTargets(session: PartSession): void {
  const scanner = createNsScanner(session.src);
  while (scanner.next()) {
    if (scanner.kind !== 'open' && scanner.kind !== 'empty') continue;
    if (scanner.local !== 'Relationship' || scanner.ns !== NS_PACKAGE_RELATIONSHIPS) continue;
    if (scanner.attr('TargetMode') !== 'External' || scanner.attr('Type')?.endsWith('/hyperlink') !== true) continue;
    const target = scanner.attrs().find((attr) => attr.name === 'Target');
    if (target === undefined) continue;
    // escapeAttr writes for double quotes; a value quoted with apostrophes must not contain one.
    const encode =
      session.src[target.start - 1] === "'"
        ? (text: string): string => escapeAttr(text).replaceAll("'", '&apos;')
        : escapeAttr;
    addScope(session, LINK, [{ start: target.start, end: target.end, text: target.value, encode }]);
  }
}

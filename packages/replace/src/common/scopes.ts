import type { NsScanner } from '@odt/xml';
import type { PartSession, ScopeOptions, TextSlot } from '../core/contract';
import type { MatchLocation } from '../types';
import { readLeaf } from './elements';

/** Hands the core one scope made of text slots in reading order. Without slots there is nothing to match. */
export function addScope(
  session: PartSession,
  where: MatchLocation,
  slots: readonly TextSlot[],
  options?: ScopeOptions,
): void {
  if (slots.length === 0) return;
  const scope = session.scope(where, options);
  for (const slot of slots) scope.text(slot);
  scope.close();
}

/**
 * Opens a scope of one slot for the element whose start tag the scanner is on, for formats that
 * store a text as plain character data: a chart's cached label, an old-style comment. Returns
 * the text it offered; undefined when the element holds none.
 */
export function walkPlainText(
  session: PartSession,
  where: MatchLocation,
  scanner: NsScanner,
  options?: ScopeOptions,
): string | undefined {
  const text = readLeaf(scanner);
  if (text === undefined || text.text === '') return undefined;
  const scope = session.scope(where, options);
  scope.text(text);
  scope.close();
  return text.text;
}

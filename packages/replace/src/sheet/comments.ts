import { createNsScanner } from '@odt/xml';
import { readLeaf, type LeafText } from '../common/elements';
import { addScope } from '../common/scopes';
import type { PartSession } from '../core/contract';
import { canonicalNs, NS_SPREADSHEET } from '../core/namespaces';
import type { MatchLocation } from '../types';
import { CELL_LIMIT, readRichString } from './rich-string';
import { decodeXstring, encodeXstring } from './xstring';

const NS_THREADED_COMMENTS = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments';

const MENTION_REASON = 'it mentions a person, and the mention is tied to its position in the text';

/**
 * Walks the notes of a sheet: the text of each is rich, like a cell's.
 *
 * Beside a threaded comment Excel keeps a note that repeats the whole thread for versions that
 * cannot show threads, written by an author named "tc={id}". Its label says it is that copy.
 */
export function walkNotes(session: PartSession, sheetName: string): void {
  const scanner = createNsScanner(session.src);
  const authors: string[] = [];
  let ns: string | undefined;
  let label = '';
  while (scanner.next()) {
    const kind = scanner.kind;
    if (kind !== 'open' && kind !== 'empty') continue;
    const depth = scanner.depth;
    if (depth === 1) {
      if (canonicalNs(scanner.ns) !== NS_SPREADSHEET) return;
      ns = scanner.ns;
    } else if (scanner.ns !== ns) {
      continue;
    } else if (depth === 3 && scanner.local === 'author') {
      authors.push(kind === 'open' ? (readLeaf(scanner)?.text ?? '') : '');
    } else if (depth === 3 && scanner.local === 'comment') {
      const author = authors[Number(scanner.attr('authorId'))];
      const copy = author !== undefined && author.startsWith('tc=');
      label = `${sheetName}!${scanner.attr('ref') ?? ''} ${copy ? 'comment (copy for older Excel)' : 'note'}`;
    } else if (depth === 4 && scanner.local === 'text' && kind === 'open') {
      const string = readRichString(scanner);
      addScope(session, { kind: 'comment', label }, string.slots, { limit: CELL_LIMIT, fixed: string.fixed });
    }
  }
}

/**
 * Walks the threaded comments of a sheet: each comment and each reply is plain text. One that
 * mentions a person records where in its text the mention sits, so it is reported, not changed.
 */
export function walkThreadedComments(session: PartSession, sheetName: string): void {
  const scanner = createNsScanner(session.src);
  let ref = '';
  let text: LeafText | undefined;
  let mentions = false;
  while (scanner.next()) {
    const kind = scanner.kind;
    const depth = scanner.depth;
    if (kind === 'close' && depth === 2 && text !== undefined && text.text !== '') {
      const where: MatchLocation = { kind: 'comment', label: `${sheetName}!${ref} comment` };
      const value = decodeXstring(text.text);
      if (mentions) session.leftUnchanged(where, value, MENTION_REASON);
      else addScope(session, where, [{ start: text.start, end: text.end, text: value, encode: encodeXstring }]);
      text = undefined;
    }
    if ((kind !== 'open' && kind !== 'empty') || scanner.ns !== NS_THREADED_COMMENTS) continue;
    if (depth === 2 && scanner.local === 'threadedComment') {
      ref = scanner.attr('ref') ?? '';
      text = undefined;
      mentions = false;
    } else if (depth === 3 && scanner.local === 'text' && kind === 'open') {
      text = readLeaf(scanner);
    } else if (depth === 4 && scanner.local === 'mention') {
      mentions = true;
    }
  }
}

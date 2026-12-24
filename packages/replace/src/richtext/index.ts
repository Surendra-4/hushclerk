import type { PartSession } from '../core/contract';
import type { MatchLocation } from '../types';
import { walkParagraphs, type RichTextOptions } from './walker';

export { walkChart } from './chart';
export type { RichTextOptions } from './walker';

/**
 * Walks a whole part and opens a scope for every WordprocessingML or DrawingML paragraph in it,
 * so that a phrase is found however its runs are split. `where` is the base location; a paragraph
 * inside another one (a text box) is reported with kind 'text-box'.
 */
export function walkRichText(session: PartSession, where: MatchLocation, options: RichTextOptions = {}): void {
  walkParagraphs(session, where, options);
}

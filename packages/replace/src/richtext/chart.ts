import type { PartSession, ScopeOptions } from '../core/contract';
import { BOUNDARY } from '../core/matcher';
import { canonicalNs, NS_CHART } from '../core/namespaces';
import type { MatchLocation } from '../types';
import { walkPlainText } from '../common/scopes';
import { walkParagraphs } from './walker';

/** The vocabulary of the chart types Office 2016 added: waterfall, funnel, treemap, sunburst, histogram. */
const NS_EXTENDED_CHART = 'http://schemas.microsoft.com/office/drawing/2014/chartex';

/** Where a string of a chart comes from: copied from a cell of its data sheet, or typed into the chart. */
type StringSource = 'cached' | 'typed';

/** Parents of the c:pt points that hold strings: a cache, one level of a multi-level category cache, or a literal list. */
const STRING_LISTS: ReadonlyMap<string, StringSource> = new Map([
  ['strCache', 'cached'],
  ['lvl', 'cached'],
  ['strLit', 'typed'],
]);

/** The data sheet of a chart in a document or a presentation: a workbook stored with the chart, which is not processed. */
export interface ChartDataSheet {
  where: MatchLocation;
  /** Why its text stays and what to do about it, worded to complete "… was left unchanged:". */
  reason: string;
}

/**
 * Walks a chart part: its rich text (titles, labels) like any other, and each string it stores
 * as a scope of one slot. The strings are the category and series names a chart keeps as caches
 * or literals, and a title or series name written straight into c:tx. Numbers (c:numCache,
 * c:numLit, cx:numDim) and formulas (c:f) are not text.
 *
 * With `cacheEchoes`, the strings are opened as echoes of that group: in a workbook they are
 * copies of cell text.
 *
 * With `dataSheet`, the chart has a data sheet of its own that keeps what the names cached from
 * it used to say. When a rule matches one of those names, that is reported, once for the chart,
 * as text left unchanged in the data sheet.
 */
export function walkChart(
  session: PartSession,
  where: MatchLocation,
  options: { cacheEchoes?: string; dataSheet?: ChartDataSheet } = {},
): void {
  const { dataSheet } = options;
  const cached: ScopeOptions | undefined =
    options.cacheEchoes === undefined ? undefined : { echoes: options.cacheEchoes };
  /** Local name of the chart element last opened at each depth; '' for an element of another vocabulary. */
  const path: string[] = [];
  const fromDataSheet: string[] = [];

  walkParagraphs(session, where, {}, (scanner) => {
    const { depth, local } = scanner;
    const extended = scanner.ns === NS_EXTENDED_CHART;
    const chart = extended || canonicalNs(scanner.ns) === NS_CHART;
    path[depth] = chart ? local : '';
    const source = chart ? stringSource(extended, local, path[depth - 1], path[depth - 2]) : undefined;
    if (source === undefined) return false;
    const text = walkPlainText(session, where, scanner, cached);
    if (text !== undefined && source === 'cached') fromDataSheet.push(text);
    return true;
  });

  // One text, so that the chart is reported once; the boundaries keep a match within one name.
  if (dataSheet !== undefined && fromDataSheet.length > 0) {
    session.leftUnchanged(dataSheet.where, fromDataSheet.join(BOUNDARY), dataSheet.reason);
  }
}

/** Whether the element at the end of the path holds one of the chart's strings, and where the string comes from. */
function stringSource(extended: boolean, local: string, parent: string, grandparent: string): StringSource | undefined {
  if (extended) {
    // cx:strDim/cx:lvl/cx:pt holds a category name; cx:numDim has the same shape for numbers.
    const holds = (local === 'pt' && parent === 'lvl' && grandparent === 'strDim') || (local === 'v' && parent === 'txData');
    return holds ? 'cached' : undefined;
  }
  if (local !== 'v') return undefined;
  if (parent === 'tx') return 'typed';
  return parent === 'pt' ? STRING_LISTS.get(grandparent) : undefined;
}

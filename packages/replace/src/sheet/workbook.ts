import { createNsScanner } from '@odt/xml';
import { canonicalNs, NS_SPREADSHEET, relationshipId } from '../core/namespaces';
import { decodeXstring } from './xstring';

/** One tab of a workbook. */
export interface SheetEntry {
  name: string;
  /** Id of the workbook relationship that leads to the sheet's part. */
  relationshipId: string;
}

/** The sheets a workbook part lists, in tab order. */
export function readSheets(src: string): SheetEntry[] {
  const scanner = createNsScanner(src);
  const sheets: SheetEntry[] = [];
  while (scanner.next()) {
    if (scanner.kind !== 'open' && scanner.kind !== 'empty') continue;
    if (canonicalNs(scanner.ns) !== NS_SPREADSHEET) continue;
    if (scanner.depth === 1 && scanner.local !== 'workbook') break;
    if (scanner.depth !== 3 || scanner.local !== 'sheet') continue;
    const name = scanner.attr('name');
    const id = relationshipId(scanner);
    if (name !== undefined && id !== undefined) sheets.push({ name: decodeXstring(name), relationshipId: id });
  }
  return sheets;
}

/** The children of a workbook that the schema puts after calcPr (CT_Workbook, ECMA-376 Part 1 §18.2.27). */
const AFTER_CALC_PR: ReadonlySet<string> = new Set([
  'oleSize',
  'customWorkbookViews',
  'pivotCaches',
  'smartTagPr',
  'smartTagTypes',
  'webPublishing',
  'fileRecoveryPr',
  'webPublishObjects',
  'extLst',
]);

/**
 * The source of a workbook part, changed so that the workbook is calculated in full when it is
 * opened (calcPr/@fullCalcOnLoad). A formula's result is stored next to the formula, and Excel
 * shows the stored one until it calculates again; after a replacement that result may still hold
 * text its formula no longer produces.
 */
export function recalculateOnLoad(src: string): string {
  const scanner = createNsScanner(src);
  let prefix: string | undefined;
  let follower = -1;
  while (scanner.next()) {
    const { kind, depth } = scanner;
    if (kind === 'close' && depth === 1 && prefix !== undefined) {
      // There is no calcPr: a new one goes ahead of the first element that has to follow it, or last.
      const at = follower < 0 ? scanner.start : follower;
      return `${src.slice(0, at)}<${prefix}calcPr fullCalcOnLoad="1"/>${src.slice(at)}`;
    }
    if ((kind !== 'open' && kind !== 'empty') || canonicalNs(scanner.ns) !== NS_SPREADSHEET) continue;
    if (depth === 1) {
      if (scanner.local !== 'workbook' || kind === 'empty') break;
      prefix = scanner.name.slice(0, -scanner.local.length);
    } else if (depth === 2 && scanner.local === 'calcPr') {
      const flag = scanner.attrs().find((attr) => attr.name === 'fullCalcOnLoad');
      if (flag === undefined) {
        const at = scanner.start + 1 + scanner.name.length;
        return `${src.slice(0, at)} fullCalcOnLoad="1"${src.slice(at)}`;
      }
      if (flag.value === '1' || flag.value === 'true') return src;
      return `${src.slice(0, flag.start)}1${src.slice(flag.end)}`;
    } else if (depth === 2 && follower < 0 && AFTER_CALC_PR.has(scanner.local)) {
      follower = scanner.start;
    }
  }
  return src;
}

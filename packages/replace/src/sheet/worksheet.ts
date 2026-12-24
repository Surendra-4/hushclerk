import { createNsScanner, type NsScanner } from '@odt/xml';
import { readLeaf, skipElement } from '../common/elements';
import { addScope } from '../common/scopes';
import type { PartSession } from '../core/contract';
import { canonicalNs, NS_SPREADSHEET } from '../core/namespaces';
import type { MatchLocation } from '../types';
import { cellAt, cellName, COLUMN_LIMIT, columnOf, parseCell, ROW_LIMIT, rowOf } from './cell-ref';
import { FIXED_REASONS, fixedRoleAt, type FixedRows } from './fixed-rows';
import { collectStringLiterals } from './formulas';
import { walkHeaderFooter } from './header-footer';
import { CELL_LIMIT, CELL_TEXT, readRichString } from './rich-string';
import type { StringUses } from './string-uses';
import { decodeXstring } from './xstring';

/** What the walker of one sheet needs to know about the workbook around it. */
export interface SheetContext {
  /** The tab name, for labels. */
  name: string;
  /** Position among the workbook's sheets, counted from 0. */
  index: number;
  /** Rows whose cells are fixed: table headers and totals, the headings a PivotTable is built from. */
  fixedRows: readonly FixedRows[];
  /** Filled in for the walker of the shared string table, which runs after every sheet. */
  uses: StringUses;
}

/** The children of the sheet element that hold formulas outside cells: under each rule, formula1, formula2 or formula. */
const RULES: ReadonlySet<string> = new Set(['dataValidations', 'conditionalFormatting']);

const HEADERS_AND_FOOTERS: ReadonlyMap<string, string> = new Map([
  ['oddHeader', 'page header'],
  ['oddFooter', 'page footer'],
  ['evenHeader', 'page header (even pages)'],
  ['evenFooter', 'page footer (even pages)'],
  ['firstHeader', 'page header (first page)'],
  ['firstFooter', 'page footer (first page)'],
]);

/**
 * Formulas and their results are never changed, only reported: once for the sheet each, from a
 * sample of the distinct texts. That is enough to say that a formula holds or produces the old
 * text, without keeping every formula of a large sheet.
 */
const LARGEST_SAMPLE = 10_000;
const FORMULAS_REASON =
  'formulas, data-validation lists and formatting rules are not changed; edit them in Excel where they should use the new text';
const RESULTS_REASON = 'they are worked out again from their formulas when Excel recalculates';

/**
 * Walks a sheet. A cell that points into the shared string table is only counted, for the walker
 * of that table; an inline string is a scope of its own, and so is each page header and footer.
 *
 * Numbers are passed over. The text inside formulas (of cells, data validation and conditional
 * formatting) and the text formulas resulted in are not changed either, but a visitor who renames
 * something should hear that a formula still looks for the old name, so both are reported.
 */
export function walkWorksheet(session: PartSession, sheet: SheetContext): void {
  const scanner = createNsScanner(session.src);
  const literals = new Set<string>();
  const results = new Set<string>();
  const sample = (formula: string | undefined): void => {
    if (formula !== undefined && literals.size < LARGEST_SAMPLE) collectStringLiterals(formula, literals);
  };
  let ns: string | undefined;
  let section = '';
  let row = 0;
  let column = 0;
  let cellType: string | undefined;
  while (scanner.next()) {
    const kind = scanner.kind;
    if (kind !== 'open' && kind !== 'empty') continue;
    const depth = scanner.depth;
    const local = scanner.ns === ns ? scanner.local : '';
    if (depth === 1) {
      if (canonicalNs(scanner.ns) !== NS_SPREADSHEET) return;
      ns = scanner.ns;
    } else if (depth === 2) {
      section = local;
      if (kind === 'open' && section !== 'sheetData' && section !== 'headerFooter' && !RULES.has(section)) {
        skipElement(scanner);
      }
    } else if (section === 'sheetData' && depth === 3 && local === 'row') {
      // A row or cell that does not say where it is follows the one before it.
      const given = Number(scanner.attr('r'));
      row = Number.isInteger(given) && given >= 1 && given <= ROW_LIMIT ? given : Math.min(row + 1, ROW_LIMIT);
      column = 0;
    } else if (section === 'sheetData' && depth === 4 && local === 'c') {
      const cell = parseCell(scanner.attr('r') ?? '');
      if (cell >= 0) {
        row = rowOf(cell);
        column = columnOf(cell);
      } else {
        column = Math.min(column + 1, COLUMN_LIMIT);
      }
      cellType = scanner.attr('t');
    } else if (kind === 'empty') {
      continue;
    } else if (section === 'sheetData' && depth === 5 && local === 'f') {
      sample(readLeaf(scanner)?.text);
    } else if (section === 'sheetData' && depth === 5 && local === 'v' && cellType === 's') {
      const index = sharedStringIndex(scanner);
      if (index >= 0) {
        sheet.uses.add(index, sheet.index, cellAt(row, column), fixedRoleAt(sheet.fixedRows, row, column));
      }
    } else if (section === 'sheetData' && depth === 5 && local === 'v' && cellType === 'str') {
      const result = readLeaf(scanner);
      if (result !== undefined && results.size < LARGEST_SAMPLE) results.add(decodeXstring(result.text));
    } else if (section === 'sheetData' && depth === 5 && local === 'is' && cellType === 'inlineStr') {
      const cell = cellAt(row, column);
      // The label is worked out when it is read: a sheet can hold a million such cells, and few match a rule.
      const where: MatchLocation = {
        kind: 'cell',
        get label() {
          return `${sheet.name}!${cellName(cell)}`;
        },
      };
      const role = fixedRoleAt(sheet.fixedRows, row, column);
      const string = readRichString(scanner);
      addScope(session, where, string.slots, {
        group: CELL_TEXT,
        limit: CELL_LIMIT,
        fixed: role === undefined ? string.fixed : FIXED_REASONS[role],
      });
    } else if (section === 'headerFooter' && depth === 3 && HEADERS_AND_FOOTERS.has(local)) {
      const label = `${sheet.name}: ${HEADERS_AND_FOOTERS.get(local)}`;
      walkHeaderFooter(session, scanner, { kind: 'sheet-header', label });
    } else if (RULES.has(section) && depth === 4 && local.startsWith('formula')) {
      sample(readLeaf(scanner)?.text);
    } else if (!RULES.has(section) || depth > 3) {
      skipElement(scanner);
    }
  }
  if (literals.size > 0) {
    const where: MatchLocation = { kind: 'cell', label: `the formulas and rules of ${sheet.name}` };
    session.leftUnchanged(where, [...literals].join('\n'), FORMULAS_REASON);
  }
  if (results.size > 0) {
    const where: MatchLocation = { kind: 'cell', label: `the formula results of ${sheet.name}` };
    session.leftUnchanged(where, [...results].join('\n'), RESULTS_REASON);
  }
}

/** The index a shared-string cell's `v` holds, read from the scanner on its start tag; -1 when it is not one. */
function sharedStringIndex(scanner: NsScanner): number {
  if (!scanner.next() || scanner.kind !== 'text') return -1;
  const digits = scanner.text().trim();
  return /^[0-9]+$/.test(digits) ? Number(digits) : -1;
}

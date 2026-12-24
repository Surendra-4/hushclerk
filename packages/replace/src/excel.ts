import type { FormatPlanner, PartJob } from './core/contract';
import { NS_OFFICE_RELATIONSHIPS } from './core/namespaces';
import { walkChart, walkRichText } from './richtext';
import { walkNotes, walkThreadedComments } from './sheet/comments';
import { readPivotSource, readTableRows, type FixedRows } from './sheet/fixed-rows';
import { CELL_TEXT } from './sheet/rich-string';
import { walkSharedStrings } from './sheet/shared-strings';
import { StringUses } from './sheet/string-uses';
import { readSheets, recalculateOnLoad } from './sheet/workbook';
import { walkWorksheet } from './sheet/worksheet';
import type { MatchLocation } from './types';

const WORKBOOK = `${NS_OFFICE_RELATIONSHIPS}/officeDocument`;
const SHARED_STRINGS = `${NS_OFFICE_RELATIONSHIPS}/sharedStrings`;
const TABLE = `${NS_OFFICE_RELATIONSHIPS}/table`;
const PIVOT_CACHE = `${NS_OFFICE_RELATIONSHIPS}/pivotCacheDefinition`;
const NOTES = `${NS_OFFICE_RELATIONSHIPS}/comments`;
const THREADED_COMMENTS = 'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment';
const DRAWING = `${NS_OFFICE_RELATIONSHIPS}/drawing`;
const CHART = `${NS_OFFICE_RELATIONSHIPS}/chart`;
/** Text boxes drawn on top of a chart. */
const CHART_SHAPES = `${NS_OFFICE_RELATIONSHIPS}/chartUserShapes`;
/** The chart types Excel 2016 added (waterfall, treemap, …), stored in a vocabulary of their own. */
const EXTENDED_CHART = 'http://schemas.microsoft.com/office/2014/relationships/chartEx';

const TAB_REASON = 'sheet tab names are used by formulas; rename the tab in Excel';

/** The smallest shared string item, `<si/>`, takes five bytes: a table of n bytes holds at most n / 5 strings. */
const SMALLEST_STRING_ITEM = 5;

/**
 * Plans a workbook: the tab names (reported, never changed), every sheet, the shared strings, and
 * then notes, comments, text boxes and charts. Once anything is written, the workbook is also set
 * to be recalculated when it is opened.
 *
 * The order carries meaning twice. The sheets count which cells show each shared string, so they
 * come before the string table; and all cell text comes before the charts, whose cached labels
 * are copies of it and change in step with it.
 *
 * Sheet names, defined names, formulas and their results, data-validation lists, pivot caches and
 * the headings that tables and PivotTables know their columns by are not changed.
 */
export const excelPlanner: FormatPlanner = async (pkg, options) => {
  const parts = new Set(pkg.parts);
  const related = async (part: string, type: string): Promise<string[]> =>
    (await pkg.relationships(part))
      .filter((rel) => rel.type === type && !rel.external && parts.has(rel.target))
      .map((rel) => rel.target);

  const jobs: PartJob[] = [];
  const planned = new Set<string>();
  const plan = (part: string, run: PartJob['run']): void => {
    if (planned.has(part)) return;
    planned.add(part);
    jobs.push({ part, run });
  };

  const [workbook] = await related('', WORKBOOK);
  const source = workbook === undefined ? undefined : await pkg.xml(workbook);
  if (workbook === undefined || source === undefined) return { jobs, issues: [] };

  const tabs = readSheets(source);
  plan(workbook, (session) => {
    for (const tab of tabs) {
      session.leftUnchanged({ kind: 'cell', label: `the name of the sheet tab "${tab.name}"` }, tab.name, TAB_REASON);
    }
  });

  const relationships = await pkg.relationships(workbook);
  const sheets: { name: string; part: string }[] = [];
  for (const tab of tabs) {
    const rel = relationships.find((candidate) => candidate.id === tab.relationshipId && !candidate.external);
    if (rel !== undefined && parts.has(rel.target)) sheets.push({ name: tab.name, part: rel.target });
  }

  // Cells whose text must stay: the headings PivotTables are built from, by sheet name, and each sheet's tables.
  const headings = new Map<string, FixedRows[]>();
  for (const cache of await related(workbook, PIVOT_CACHE)) {
    const definition = await pkg.xml(cache);
    const built = definition === undefined ? undefined : readPivotSource(definition);
    if (built !== undefined) headings.set(built.sheet, [...(headings.get(built.sheet) ?? []), built.rows]);
  }

  const [strings] = await related(workbook, SHARED_STRINGS);
  const tableSize = strings === undefined ? 0 : (pkg.archive.get(strings)?.size ?? 0);
  const uses = new StringUses(Math.floor(tableSize / SMALLEST_STRING_ITEM));
  for (const [index, sheet] of sheets.entries()) {
    const fixedRows = [...(headings.get(sheet.name) ?? [])];
    for (const table of await related(sheet.part, TABLE)) {
      const definition = await pkg.xml(table);
      if (definition !== undefined) fixedRows.push(...readTableRows(definition));
    }
    plan(sheet.part, (session) => walkWorksheet(session, { name: sheet.name, index, fixedRows, uses }));
  }
  if (strings !== undefined) {
    const names = sheets.map((sheet) => sheet.name);
    plan(strings, (session) => walkSharedStrings(session, uses, names));
  }

  if (options.notesAndComments) {
    for (const sheet of sheets) {
      for (const notes of await related(sheet.part, NOTES)) {
        plan(notes, (session) => walkNotes(session, sheet.name));
      }
      for (const comments of await related(sheet.part, THREADED_COMMENTS)) {
        plan(comments, (session) => walkThreadedComments(session, sheet.name));
      }
    }
  }

  for (const sheet of sheets) {
    const textBox: MatchLocation = { kind: 'text-box', label: `${sheet.name}: text box` };
    const chart: MatchLocation = { kind: 'chart', label: `${sheet.name}: chart` };
    for (const drawing of await related(sheet.part, DRAWING)) {
      plan(drawing, (session) => walkRichText(session, textBox));
      for (const part of await related(drawing, CHART)) {
        plan(part, (session) => walkChart(session, chart, { cacheEchoes: CELL_TEXT }));
        for (const shapes of await related(part, CHART_SHAPES)) {
          plan(shapes, (session) => walkRichText(session, chart));
        }
      }
      for (const part of await related(drawing, EXTENDED_CHART)) {
        plan(part, (session) => walkChart(session, chart, { cacheEchoes: CELL_TEXT }));
      }
    }
  }
  // Formula results still hold what they held; Excel shows them until the workbook is calculated again.
  return { jobs, issues: [], finish: () => [{ part: workbook, rewrite: recalculateOnLoad }] };
};

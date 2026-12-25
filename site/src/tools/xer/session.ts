/**
 * The schedule viewer's side of the engine: it holds the open file and the list of rows on show,
 * and answers the page with summaries and with the rows in view. It runs in the worker (see
 * xer.worker.ts) and touches nothing a worker lacks, so the tests run it as it is.
 */
import {
  XER_ENCODINGS,
  buildOutline,
  compareSchedules,
  drivingPath,
  exportPdf,
  exportXlsx,
  indexXerFile,
  preloadPdfExport,
  readXer,
} from '@odt/xer';
import type { Activity, ConstraintType, Outline, PageSize, Project, XerFile, XerIndex } from '@odt/xer';
import type { PdfFonts } from '../../ui/pdf-fonts';
import { buildComparison } from './comparison';
import type { Comparison } from './comparison';
import type { DateMark } from './format';
import type {
  ActivityRow,
  ChainLink,
  ChangeRow,
  CompareOutcome,
  CriticalRule,
  Filter,
  OpenOptions,
  ProjectSummary,
  Row,
  ScheduleSummary,
  ViewRequest,
  ViewUpdate,
} from './protocol';
import { blockRange } from './row-cache';
import type { RowRange } from './row-cache';
import { bandsAbove, rowOf, visibleRows } from './view-rows';

/** What P6 takes a day to be when the project's default calendar is not in the file. */
const STANDARD_HOURS_PER_DAY = 8;

const START_CONSTRAINTS: ReadonlySet<ConstraintType> = new Set([
  'startOn',
  'startOnOrBefore',
  'startOnOrAfter',
  'mandatoryStart',
]);
const FINISH_CONSTRAINTS: ReadonlySet<ConstraintType> = new Set([
  'finishOn',
  'finishOnOrBefore',
  'finishOnOrAfter',
  'mandatoryFinish',
]);

/** Ends the reading of a file that was given up, or that another file or project overtook. The page knows it by its code. */
class ReadStopped extends Error {
  override readonly name = 'ReadStopped';
  readonly code = 'stopped';

  constructor() {
    super('The file is no longer wanted');
  }
}

const NO_FILTER: Filter = { search: '', statuses: [], criticalOnly: false };

/** A file that has been read, with what is looked up in it. */
interface OpenedFile {
  file: XerFile;
  index: XerIndex;
  /** The outline of each exported project, by its uid. */
  outlines: Map<number, Outline>;
}

/** The project on show, and which of its rows are. */
interface ShownProject {
  source: OpenedFile;
  project: Project;
  outline: Outline;
  /** Where each activity is in the outline, by its position in `project.activities`. */
  outlineIndexOf: Int32Array;
  activityIndexOf: Map<number, number>;
  /** The `wbsIndex` of every collapsed band. */
  collapsed: Set<number>;
  filter: Filter;
  /** "id\nname" of every activity in small letters, made when a search first needs it. */
  searchText: string[] | null;
  /** Outline positions of the rows on show. */
  rows: Int32Array;
  /** The earlier version this project is compared with, if any. */
  comparison: Comparison | null;
}

function time(date: Date | null): number | null {
  return date === null ? null : date.getTime();
}

function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

function readFile(bytes: Uint8Array, options: OpenOptions): OpenedFile {
  const file = readXer(bytes, options);
  return {
    file,
    index: indexXerFile(file),
    outlines: new Map(file.projects.map((project) => [project.uid, buildOutline(project)])),
  };
}

function criticalRule(project: Project, index: XerIndex): CriticalRule {
  const definition = project.criticalDefinition;
  if (definition.by === 'longestPath') return { by: 'longestPath' };
  const calendar = project.defaultCalendarUid === null ? undefined : index.calendars.get(project.defaultCalendarUid);
  return {
    by: 'totalFloat',
    thresholdDays: definition.thresholdHours / (calendar?.hoursPerDay ?? STANDARD_HOURS_PER_DAY),
  };
}

function summarizeProject(project: Project, outline: Outline, index: XerIndex): ProjectSummary {
  let criticalCount = 0;
  let longestId = 0;
  for (const activity of project.activities) {
    if (activity.critical) criticalCount++;
    if (activity.activityId.length > longestId) longestId = activity.activityId.length;
  }
  let depth = 0;
  for (const entry of outline.rows) if (entry.kind === 'activity' && entry.level > depth) depth = entry.level;
  return {
    uid: project.uid,
    projectId: project.projectId,
    name: project.name,
    dataDate: time(project.dataDate),
    start: time(outline.start),
    finish: time(outline.finish),
    activityCount: project.activities.length,
    criticalCount,
    criticalRule: criticalRule(project, index),
    depth,
    longestId,
  };
}

function summarize({ file, index, outlines }: OpenedFile): ScheduleSummary {
  return {
    encoding: file.encoding,
    encodings: XER_ENCODINGS.map(({ encoding, script }) => ({ encoding, script })),
    suspectEncoding: file.warnings.some((warning) => warning.code === 'suspect-encoding'),
    projects: file.projects.flatMap((project) => {
      const outline = outlines.get(project.uid);
      return outline === undefined ? [] : [summarizeProject(project, outline, index)];
    }),
    // The doubt about the encoding is said on its own, beside the way to put it right.
    warnings: file.warnings.filter((warning) => warning.code !== 'suspect-encoding').map((warning) => warning.message),
  };
}

function show(source: OpenedFile, project: Project): ShownProject {
  const outline = source.outlines.get(project.uid);
  if (outline === undefined) throw new Error('The open file has no such project');
  const outlineIndexOf = new Int32Array(project.activities.length);
  outline.rows.forEach((entry, outlineIndex) => {
    if (entry.kind === 'activity') outlineIndexOf[entry.activityIndex] = outlineIndex;
  });
  return {
    source,
    project,
    outline,
    outlineIndexOf,
    activityIndexOf: new Map(project.activities.map((activity, activityIndex) => [activity.uid, activityIndex])),
    collapsed: new Set(),
    filter: NO_FILTER,
    searchText: null,
    rows: new Int32Array(0),
    comparison: null,
  };
}

/** P6 writes A after an actual date and an asterisk after a date that a constraint holds. */
function dateMark(actual: Date | null, activity: Activity, constraints: ReadonlySet<ConstraintType>): DateMark {
  if (actual !== null) return 'actual';
  const { primaryConstraint, secondaryConstraint } = activity;
  const held =
    (primaryConstraint !== null && constraints.has(primaryConstraint.type)) ||
    (secondaryConstraint !== null && constraints.has(secondaryConstraint.type));
  return held ? 'constrained' : null;
}

/**
 * Where an activity's bar divides into the part done and the part still to do. P6 draws the
 * actual bar of an activity in progress up to the data date and its remaining bar from the
 * remaining early start, which leaves a gap where work is suspended.
 */
function barParts(activity: Activity, dataDate: number | null): Pick<ActivityRow, 'doneEnd' | 'restStart'> {
  const start = time(activity.start);
  const finish = time(activity.finish);
  if (start === null || finish === null) return { doneEnd: null, restStart: null };
  if (activity.status === 'completed') return { doneEnd: finish, restStart: null };
  if (activity.status === 'notStarted') return { doneEnd: null, restStart: start };
  const restStart = clamp(time(activity.remainingEarlyStart) ?? dataDate ?? start, start, finish);
  return { doneEnd: clamp(dataDate ?? restStart, start, restStart), restStart };
}

function rowAt(view: ShownProject, row: number): Row {
  const outlineIndex = view.rows[row];
  const entry = view.outline.rows[outlineIndex];
  if (entry.kind === 'wbs') {
    const node = view.project.wbs[entry.wbsIndex];
    const earlier = view.comparison?.earlierOfBand.get(entry.wbsIndex);
    return {
      kind: 'wbs',
      outlineIndex,
      level: entry.level,
      code: node.code,
      name: node.name,
      start: time(entry.start),
      finish: time(entry.finish),
      collapsed: view.collapsed.has(entry.wbsIndex),
      ...(earlier === undefined ? {} : { earlier }),
    };
  }
  const activity = view.project.activities[entry.activityIndex];
  const earlier = view.comparison?.earlierOf.get(activity.uid);
  return {
    kind: 'activity',
    outlineIndex,
    level: entry.level,
    uid: activity.uid,
    activityId: activity.activityId,
    name: activity.name,
    shape: activity.type === 'startMilestone' || activity.type === 'finishMilestone' ? activity.type : 'bar',
    status: activity.status,
    start: time(activity.start),
    finish: time(activity.finish),
    startMark: dateMark(activity.actualStart, activity, START_CONSTRAINTS),
    finishMark: dateMark(activity.actualFinish, activity, FINISH_CONSTRAINTS),
    originalDays: activity.originalDurationDays,
    remainingDays: activity.remainingDurationDays,
    totalFloatDays: activity.totalFloatDays,
    percentComplete: activity.percentComplete,
    critical: activity.critical,
    ...barParts(activity, time(view.project.dataDate)),
    ...(earlier === undefined ? {} : { earlier }),
  };
}

function rowsIn(view: ShownProject, { from, to }: RowRange): Row[] {
  const rows: Row[] = [];
  const end = Math.min(to, view.rows.length);
  for (let row = Math.max(0, from); row < end; row++) rows.push(rowAt(view, row));
  return rows;
}

/** The filter as a test of one activity, or null when it lets every activity through. */
function filterTest(view: ShownProject): ((activityIndex: number) => boolean) | null {
  const { filter } = view;
  const { activities } = view.project;
  const words = filter.search.toLowerCase().split(/\s+/).filter((word) => word !== '');
  const statuses = filter.statuses.length === 0 ? null : new Set(filter.statuses);
  if (words.length === 0 && statuses === null && !filter.criticalOnly) return null;

  if (words.length > 0) {
    view.searchText ??= activities.map(({ activityId, name }) => `${activityId}\n${name}`.toLowerCase());
  }
  const text = words.length > 0 ? view.searchText : null;
  return (activityIndex) => {
    const activity = activities[activityIndex];
    if (filter.criticalOnly && !activity.critical) return false;
    if (statuses !== null && !statuses.has(activity.status)) return false;
    if (text !== null) {
      for (const word of words) if (!text[activityIndex].includes(word)) return false;
    }
    return true;
  };
}

/**
 * The functions the page calls. Each call that changes the view answers with the rows to draw.
 *
 * @param loadFonts fetches the fonts a PDF is written with; the worker gives the site's own
 */
export function createSession(loadFonts: () => Promise<PdfFonts>) {
  let shown: ShownProject | null = null;
  let opened: OpenedFile | null = null;
  let viewId = 0;
  /** Counts the files asked for and given up, so that one still on its way can tell that it is no longer wanted. */
  let openTurn = 0;
  /** The same for the files compared with. */
  let compareTurn = 0;

  const shownProject = (): ShownProject => {
    if (shown === null) throw new Error('No project is on show');
    return shown;
  };

  /** Works out the rows on show afresh and answers with the ones the page asked for. */
  const refresh = (view: ShownProject, request: ViewRequest): ViewUpdate => {
    const { rows, matchCount } = visibleRows(view.outline.rows, view.collapsed, filterTest(view));
    view.rows = rows;
    viewId++;
    return {
      viewId,
      rowCount: rows.length,
      matchCount,
      keptRow: request.keep === null ? -1 : rowOf(rows, request.keep),
      from: Math.max(0, request.rows.from),
      rows: rowsIn(view, request.rows),
    };
  };

  return {
    /**
     * Reads a file and makes it the open one. A file that cannot be read leaves the one that was
     * open as it was, and so does one that is overtaken by another call to `open` or `close` while
     * its bytes are on their way, as they can be for seconds from a network drive.
     *
     * @throws the engine's XerError, whose `code` says why the file could not be read; or an error
     * with the code 'stopped' when it was overtaken
     */
    async open(file: Blob, options: OpenOptions): Promise<ScheduleSummary> {
      const turn = ++openTurn;
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (turn !== openTurn) throw new ReadStopped();
      opened = readFile(bytes, options);
      shown = null;
      viewId++;
      return summarize(opened);
    },

    /** Lets go of the open file, and of one that is on its way. */
    close(): void {
      openTurn++;
      opened = null;
      shown = null;
      viewId++;
    },

    /** Puts a project of the open file on show, with every band open and nothing filtered out. */
    showProject(projectUid: number, rows: RowRange): ViewUpdate {
      const project = opened?.file.projects.find((candidate) => candidate.uid === projectUid);
      if (opened === null || project === undefined) throw new Error('The open file has no such project');
      shown = show(opened, project);
      return refresh(shown, { rows, keep: null });
    },

    setFilter(filter: Filter, request: ViewRequest): ViewUpdate {
      const view = shownProject();
      view.filter = filter;
      return refresh(view, request);
    },

    /** Collapses or opens the band at an outline position. */
    setCollapsed(outlineIndex: number, collapsed: boolean, request: ViewRequest): ViewUpdate {
      const view = shownProject();
      const entry = view.outline.rows[outlineIndex];
      if (entry.kind === 'wbs') {
        if (collapsed) view.collapsed.add(entry.wbsIndex);
        else view.collapsed.delete(entry.wbsIndex);
      }
      return refresh(view, request);
    },

    /** Collapses every band but the outermost, which would otherwise hide the whole project, or opens them all. */
    setAllCollapsed(collapsed: boolean, request: ViewRequest): ViewUpdate {
      const view = shownProject();
      view.collapsed.clear();
      if (collapsed) {
        for (const entry of view.outline.rows) {
          if (entry.kind === 'wbs' && entry.level > 0) view.collapsed.add(entry.wbsIndex);
        }
      }
      return refresh(view, request);
    },

    /**
     * Opens the bands above an outline position so that its row shows, and answers with the rows
     * around it: `keptRow` is where it shows, or -1 when the filter leaves it out.
     *
     * @param around how many rows the page draws at a time
     */
    reveal(outlineIndex: number, around: number): ViewUpdate {
      const view = shownProject();
      for (const wbsIndex of bandsAbove(view.outline.rows, outlineIndex)) view.collapsed.delete(wbsIndex);
      const update = refresh(view, { rows: { from: 0, to: 0 }, keep: outlineIndex });
      const rows = blockRange(Math.max(0, update.keptRow - around), update.keptRow + around);
      return { ...update, from: rows.from, rows: rowsIn(view, rows) };
    },

    /** Rows of the view named `forView`; null when the view has changed since. */
    rows(forView: number, from: number, to: number): Row[] | null {
      return shown === null || forView !== viewId ? null : rowsIn(shown, { from, to });
    },

    /**
     * The chain of activities that decides when an activity can start: the activity, what drives
     * it, what drives those, and so on back, earliest first.
     */
    drivingChain(activityUid: number): ChainLink[] {
      const view = shownProject();
      const { index } = view.source;
      return drivingPath(index, { activityUid }).activityUids.flatMap((uid): ChainLink[] => {
        const activity = index.activities.get(uid);
        if (activity === undefined) return [];
        const activityIndex = activity.projectUid === view.project.uid ? view.activityIndexOf.get(uid) : undefined;
        return [
          {
            uid,
            activityId: activity.activityId,
            name: activity.name,
            start: time(activity.start),
            finish: time(activity.finish),
            outlineIndex: activityIndex === undefined ? null : view.outlineIndexOf[activityIndex],
            isTarget: uid === activityUid,
          },
        ];
      });
    },

    /**
     * Compares the project on show with the matching project of another file, which is another
     * version of the same schedule. The version with the later data date is the later one: when
     * that is the file given here, it takes the place of the open file, and the project that was
     * on show becomes the earlier version. With equal or missing data dates the open one is later.
     *
     * @throws the engine's XerError when the other file cannot be read; or an error with the code
     * 'stopped' when another project was put on show, or another file was given, while its bytes
     * were on their way
     */
    async compareWith(file: Blob, options: OpenOptions, request: ViewRequest): Promise<CompareOutcome> {
      const view = shownProject();
      const turn = ++compareTurn;
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (shown !== view || turn !== compareTurn) throw new ReadStopped();
      const other = readFile(bytes, options);

      const asEarlier = compareSchedules(other.file, view.source.file, { laterProject: view.project });
      const otherProject = other.file.projects.find((project) => project.uid === asEarlier.earlier.uid);
      const { dataDate: otherDate } = asEarlier.earlier;
      const { dataDate: shownDate } = asEarlier.later;
      if (otherProject === undefined || otherDate === null || shownDate === null || otherDate <= shownDate) {
        view.comparison = buildComparison(asEarlier, view.project, view.outline);
        return { nowShowing: null, summary: view.comparison.summary, view: refresh(view, request) };
      }

      const result = compareSchedules(view.source.file, other.file, {
        earlierProject: view.project,
        laterProject: otherProject,
      });
      opened = other;
      shown = show(other, otherProject);
      shown.filter = view.filter;
      shown.comparison = buildComparison(result, otherProject, shown.outline);
      return {
        nowShowing: { schedule: summarize(other), projectUid: otherProject.uid },
        summary: shown.comparison.summary,
        // The selection was a row of the project that is no longer on show.
        view: refresh(shown, { rows: request.rows, keep: null }),
      };
    },

    /** Ends the comparison: rows no longer carry the earlier version's dates. */
    clearComparison(request: ViewRequest): ViewUpdate {
      const view = shownProject();
      view.comparison = null;
      return refresh(view, request);
    },

    /** Rows `from` up to `to` of the table of changes, the largest slip first. */
    changes(from: number, to: number): ChangeRow[] {
      return shownProject().comparison?.changes.slice(from, to) ?? [];
    },

    /** The project on show as an Excel workbook, with the comparison when there is one. */
    exportWorkbook(): Promise<Blob> {
      const view = shownProject();
      return exportXlsx(view.source.file, { project: view.project, comparison: view.comparison?.result });
    },

    /**
     * Fetches what a PDF needs ahead of the first one, the fonts and the engine's own PDF code,
     * so that the export still works for a visitor who has gone offline since the page loaded.
     */
    async preloadPdf(): Promise<void> {
      await Promise.all([loadFonts(), preloadPdfExport()]);
    },

    /**
     * The project on show as a PDF: the table and the chart, on as many pages as they need.
     *
     * @throws the font loader's error when the fonts cannot be fetched
     */
    async exportPdf(pageSize: PageSize): Promise<Blob> {
      const view = shownProject();
      const fonts = await loadFonts();
      return exportPdf(view.source.file, {
        project: view.project,
        fonts: fonts.regular,
        boldFont: fonts.bold[0],
        pageSize,
      });
    },
  };
}

/** The worker's functions, as the page's proxy types them. */
export type Session = ReturnType<typeof createSession>;

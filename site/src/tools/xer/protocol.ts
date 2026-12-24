/**
 * What crosses between the worker, which holds the schedule, and the page, which shows it. All of
 * it is plain data, and none of it grows with the schedule: a summary when a file opens, then the
 * rows in view, a block at a time.
 *
 * Times are numbers: the engine's Dates as milliseconds, whose UTC fields hold the wall-clock
 * time written in the file.
 */
import type { ActivityStatus, XerEncoding } from '@odt/xer';
import type { DateMark } from './format';
import type { RowRange } from './row-cache';

/** How to read the file. */
export interface OpenOptions {
  /** Leave out to have the engine choose. */
  encoding?: XerEncoding;
  /** Read a file that is cut off before its end as far as it goes. */
  allowTruncated?: boolean;
}

/** How the project decides that an activity is critical. */
export type CriticalRule =
  | {
      by: 'totalFloat';
      /** Total float at or below this many days of the project's default calendar is critical. */
      thresholdDays: number;
    }
  | { by: 'longestPath' };

/** One project of the open file, as the bar above the schedule describes it. */
export interface ProjectSummary {
  uid: number;
  projectId: string;
  name: string;
  dataDate: number | null;
  /** Earliest start of the project's activities. */
  start: number | null;
  /** Their latest finish. */
  finish: number | null;
  activityCount: number;
  criticalCount: number;
  criticalRule: CriticalRule;
  /** The level of the deepest activity in the outline, which is how far the table indents. */
  depth: number;
  /** The number of characters in the longest Activity ID. */
  longestId: number;
}

/** An encoding the engine can read a file with, and the script it serves. */
interface EncodingChoice {
  encoding: XerEncoding;
  /** "Cyrillic", "Western European". */
  script: string;
}

/** What the page learns about a file when it opens. */
export interface ScheduleSummary {
  /** The encoding the text was read with. */
  encoding: XerEncoding;
  /** Every encoding the file could be read with instead, the likeliest first. */
  encodings: EncodingChoice[];
  /**
   * True when the engine assumed Windows-1252 and the names came out mostly as accented letters:
   * the file was probably written in another code page, and the names are garbled.
   */
  suspectEncoding: boolean;
  /** The projects that were exported, in file order. Never empty. */
  projects: ProjectSummary[];
  /** What else the engine left out or guessed while reading, each a sentence. */
  warnings: string[];
}

/** A row's dates in the earlier of two versions that are being compared. */
export interface EarlierDates {
  start: number | null;
  finish: number | null;
}

interface RowBase {
  /** Position in the project's outline: the row's identity for as long as the project is open. */
  outlineIndex: number;
  /** Depth in the WBS: 0 for the outermost band, one more for whatever is under a band. */
  level: number;
  name: string;
  start: number | null;
  finish: number | null;
  /** Present while two versions are compared, on a row that the earlier version has too. */
  earlier?: EarlierDates;
}

/** A WBS band, with the earliest start and latest finish of everything under it. */
export interface BandRow extends RowBase {
  kind: 'wbs';
  /** The WBS code from the root down: "EC00515.Mech.Lifts". */
  code: string;
  collapsed: boolean;
}

export interface ActivityRow extends RowBase {
  kind: 'activity';
  uid: number;
  activityId: string;
  /** A milestone is drawn as a diamond: at its start, or at its finish. */
  shape: 'bar' | 'startMilestone' | 'finishMilestone';
  status: ActivityStatus;
  startMark: DateMark;
  finishMark: DateMark;
  originalDays: number;
  remainingDays: number;
  /** Null where P6 leaves the column empty, as it does once an activity is complete. */
  totalFloatDays: number | null;
  /** 0 to 100. */
  percentComplete: number;
  /** Critical by the project's own rule. */
  critical: boolean;
  /** Where the part of the bar that is done ends; null when nothing is done. */
  doneEnd: number | null;
  /** Where the part still to do begins; null when nothing remains. */
  restStart: number | null;
}

export type Row = BandRow | ActivityRow;

/** Which activities to list. */
export interface Filter {
  /** Words to find in the Activity ID or the name; every one of them must be there. */
  search: string;
  /** The statuses to list; empty lists them all. */
  statuses: ActivityStatus[];
  criticalOnly: boolean;
}

/** What the page tells the worker when it asks for the view to change. */
export interface ViewRequest {
  /** The rows the page will draw first, so that they come back with the answer. */
  rows: RowRange;
  /** Outline position of the selected row, to learn where it shows afterwards. */
  keep: number | null;
}

/** The view after a change: how long it is now, and the rows that were asked for. */
export interface ViewUpdate {
  /** Names this view. Rows are asked for by it, and refused once the view has changed again. */
  viewId: number;
  rowCount: number;
  /** Activities that pass the filter, whether or not a collapsed band hides them. */
  matchCount: number;
  /** The row at which the kept selection shows now, or -1 when it is hidden. */
  keptRow: number;
  /** The first of `rows`. */
  from: number;
  rows: Row[];
}

/** One activity of a driving chain. */
export interface ChainLink {
  uid: number;
  activityId: string;
  name: string;
  start: number | null;
  finish: number | null;
  /** Where the activity is in the open project's outline; null when it belongs to another project of the file. */
  outlineIndex: number | null;
  /** True for the activity the chain leads to. */
  isTarget: boolean;
}

/** One of the two versions of a schedule that were compared. */
export interface ComparedVersion {
  projectId: string;
  dataDate: number | null;
  /** The latest finish among its activities. */
  finish: number | null;
}

/** What changed between two versions, as far as the sentences above the table of changes say it. */
export interface ComparisonSummary {
  earlier: ComparedVersion;
  later: ComparedVersion;
  /** How far the project's finish moved, positive when later; null when a version has no finish. */
  finishSlip: { calendarDays: number; workingDays: number | null } | null;
  /** True when a calendar of the later file could not be read, so that working days are estimates. */
  workingDaysApproximate: boolean;
  /** Activities that are in both versions, matched by their Activity ID. */
  matched: number;
  /** Activities whose finish is later than it was, and earlier than it was. */
  finishLater: number;
  finishEarlier: number;
  /** Activities that only the later version has, and that only the earlier one has. */
  added: number;
  deleted: number;
  /** Rows of the table of changes. */
  changeCount: number;
  /** The earliest start and the latest finish the earlier version gives the activities still there. */
  earlierStart: number | null;
  earlierFinish: number | null;
}

/** A row of the table of changes: an activity whose finish moved, or that is in one version only. */
export interface ChangeRow {
  kind: 'moved' | 'added' | 'deleted';
  activityId: string;
  name: string;
  /** Finish in the earlier version; null for an activity that was added, or that had none. */
  finishBefore: number | null;
  /** Finish in the later version; null for an activity that was deleted, or that has none. */
  finishAfter: number | null;
  /**
   * Calendar days the finish moved, positive when later, and 0 when it moved within its day. Null
   * when a version gives the activity no finish to count from, as for one that is in one version only.
   */
  movedDays: number | null;
  /** Where the activity is in the open project's outline; null for a deleted one, which is not in it. */
  outlineIndex: number | null;
}

/** The result of adding the other version of the open schedule. */
export interface CompareOutcome {
  /**
   * Set when the file that was added is the later version: it has taken the place of the open
   * schedule, with this project on show, and the schedule that was open is now the earlier one.
   */
  nowShowing: { schedule: ScheduleSummary; projectUid: number } | null;
  summary: ComparisonSummary;
  view: ViewUpdate;
}

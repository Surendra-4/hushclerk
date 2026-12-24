/**
 * The schedule model read from a Primavera P6 .xer file. The reader produces it; the table, the
 * Gantt chart, comparison and export consume it, and nothing else crosses between them.
 *
 * Everything here is plain data (objects, arrays, Maps, Dates, numbers, strings), so a whole
 * XerFile survives postMessage, with the references shared inside it still shared on arrival.
 *
 * Dates. The file stores wall-clock times with no time zone ("2026-03-02 08:00"). Each becomes a
 * Date whose UTC fields hold that wall-clock time: read them with getUTCFullYear(), getUTCHours()
 * and so on, format them with `timeZone: 'UTC'`, and never through the local-time getters.
 * A Date here is a value, not to be changed in place: fields of one activity or assignment that
 * hold the same moment share one Date object.
 *
 * Identifiers. A `uid` is the row key P6 assigned in its database. It is unique within its kind
 * within one file and it is what the `...Uid` references point at, but it differs between two
 * exports of the same schedule: match activities across files by `activityId`, never by `uid`.
 * P6's keys are positive whole numbers. Files from other tools may use text keys or none; those
 * rows get negative uids.
 *
 * Durations. P6 stores working time in hours. Each `...Days` value is the hours divided by the
 * hours per day of the calendar named beside it, which is how P6 shows days when it is set to
 * take hours per day from the assigned calendar.
 */

export interface XerFile {
  header: XerHeader;
  /** The character encoding the text was read with. */
  encoding: XerEncoding;
  /** The projects that were exported, in file order. Never empty. */
  projects: Project[];
  /**
   * Projects that were not exported themselves. P6 puts into the file only those of their
   * activities that an exported project has a relationship with, so that the relationship has
   * both ends: enough to name an outside predecessor, not a schedule to show on its own.
   */
  externalProjects: Project[];
  /** Global, project and resource calendars. */
  calendars: Calendar[];
  /** Parents before children. */
  resources: Resource[];
  roles: Role[];
  /** In P6's order; global codes and those of every project. */
  activityCodes: ActivityCode[];
  /** User-defined fields of projects, WBS nodes, activities, resources and assignments. */
  userFields: UserField[];
  /** Every table found in the file, known to this reader or not, in file order. */
  tables: TableSummary[];
  /** Things a reader of the schedule should know about, none of which stopped the file being read. */
  warnings: XerWarning[];
}

/** The ERMHDR line that starts every file. */
export interface XerHeader {
  /** Version of P6 that wrote the file, such as "19.12". */
  version: string;
  /** The day the file was exported. */
  exportDate: Date | null;
  /** Login name of the person who exported it. */
  userName: string;
  /** Their full name. */
  userFullName: string;
  database: string;
  /** Base currency of the exporting database, such as "USD". */
  currency: string;
}

/** A character encoding that can be asked for: UTF-8 or a Windows code page. */
export type XerEncoding =
  | 'utf-8'
  | 'windows-1250'
  | 'windows-1251'
  | 'windows-1252'
  | 'windows-1253'
  | 'windows-1254'
  | 'windows-1255'
  | 'windows-1256'
  | 'windows-1257'
  | 'windows-1258'
  | 'windows-874'
  | 'shift_jis'
  | 'gbk'
  | 'euc-kr'
  | 'big5';

export interface TableSummary {
  /** As written in the file, such as "TASKPRED". */
  name: string;
  fields: string[];
  rowCount: number;
}

export type XerWarningCode =
  /** The file ends without its end marker and was read as far as it goes. */
  | 'truncated'
  /** Rows with more or fewer values than their table has fields. */
  | 'ragged-rows'
  /** Rows left out because they have no usable id, or repeat one. */
  | 'bad-rows'
  /** Rows left out because the project, activity or other row they belong to is not in the file. */
  | 'orphan-rows'
  /** Relationships left out because one of their two activities is not in the file. */
  | 'external-relationships'
  /** Values that are not a date, a number or a code this reader knows; each is read as empty or as the default. */
  | 'unreadable-values'
  /** Calendars whose working time could not be read; a standard week of their hours per day is assumed. */
  | 'unreadable-calendars'
  /** Activities that name a calendar the file does not have. */
  | 'missing-calendars'
  /**
   * Names and notes that are mostly bytes outside ASCII, read as Windows-1252 because nothing said
   * otherwise: the file was probably written in another code page, and reading it again with
   * the right `encoding` will put the names right.
   */
  | 'suspect-encoding';

export interface XerWarning {
  code: XerWarningCode;
  /** A sentence for a person, with the table and the number of rows concerned. */
  message: string;
  /** The table concerned, when there is exactly one. */
  table: string | null;
  /** How many rows or values are concerned. */
  count: number;
}

export interface Project {
  uid: number;
  /** The Project ID a planner sees, such as "EC00515". */
  projectId: string;
  /** The project's name, which P6 keeps on the root WBS node; the Project ID when there is none. */
  name: string;
  /**
   * The data date: progress is recorded up to it and remaining work is scheduled from it.
   * Null when the file does not record one.
   */
  dataDate: Date | null;
  /** Planned Start: the earliest P6 lets the project's activities start. */
  plannedStart: Date | null;
  /** Must Finish By: the project's finish constraint, when it has one. */
  mustFinishBy: Date | null;
  /** Scheduled Finish: the latest early finish P6 calculated the last time the project was scheduled. */
  scheduledFinish: Date | null;
  /** The calendar new activities get, and the lag calendar when the schedule options say so. */
  defaultCalendarUid: number | null;
  /** How P6 was told to decide which activities are critical. */
  criticalDefinition: CriticalDefinition;
  /** The options P6 last scheduled the project with; null when the file does not carry them. */
  scheduleOptions: ScheduleOptions | null;
  /** The WBS tree, parents before children and siblings in P6's order; the root comes first. */
  wbs: WbsNode[];
  /** In file order. */
  activities: Activity[];
  /**
   * Relationships whose successor is in this project (P6 keeps a relationship with its
   * successor). The predecessor may be in another project of the same file, exported or external.
   */
  relationships: Relationship[];
  assignments: Assignment[];
  /** Notebook entries of the project's activities and WBS nodes. */
  notes: Note[];
}

/**
 * P6 marks an activity critical either when its total float is at or below a threshold, or when
 * it lies on the longest path. The project records which.
 */
export type CriticalDefinition =
  | { by: 'totalFloat'; thresholdHours: number }
  | { by: 'longestPath' };

/** The settings of P6's Schedule Options dialog that decide how the dates in the file were calculated. */
export interface ScheduleOptions {
  /** What P6 did with an activity that progressed before its predecessors allowed. */
  outOfSequence: 'retainedLogic' | 'progressOverride' | 'actualDates';
  /** The calendar in which relationship lag is counted. */
  lagCalendar: LagCalendar;
  /** Whether total float is late start − early start, late finish − early finish, or the smaller. */
  totalFloatFrom: 'start' | 'finish' | 'smallest';
  /** Activities without successors were made critical. */
  openEndsCritical: boolean;
  /** Start-to-start lag is counted from the predecessor's early start rather than its actual start. */
  startToStartLagFromEarlyStart: boolean;
  /** Expected finish dates were used to set remaining durations. */
  usesExpectedFinish: boolean;
}

export type LagCalendar = 'predecessor' | 'successor' | 'twentyFourHour' | 'projectDefault';

export interface WbsNode {
  uid: number;
  projectUid: number;
  /** Null for the root, which stands for the project itself. */
  parentUid: number | null;
  /** Depth in the tree: 0 for the root. */
  level: number;
  /** This node's own code, such as "Lifts". */
  shortCode: string;
  /** The WBS code P6 shows: the short codes from the root down, such as "EC00515.Mech.Lifts". */
  code: string;
  name: string;
}

export type ActivityType =
  | 'task'
  | 'resourceDependent'
  | 'levelOfEffort'
  | 'startMilestone'
  | 'finishMilestone'
  | 'wbsSummary';

export type ActivityStatus = 'notStarted' | 'inProgress' | 'completed';

export type PercentCompleteType = 'duration' | 'physical' | 'units';

export type ConstraintType =
  | 'startOn'
  | 'startOnOrBefore'
  | 'startOnOrAfter'
  | 'finishOn'
  | 'finishOnOrBefore'
  | 'finishOnOrAfter'
  | 'mandatoryStart'
  | 'mandatoryFinish'
  | 'asLateAsPossible';

export interface Constraint {
  type: ConstraintType;
  /** Null for As Late As Possible, which has no date. */
  date: Date | null;
}

/**
 * One activity, with the values of P6's own columns. Dates the file leaves empty are null, and
 * P6 leaves many empty on purpose: actual dates before work starts, late dates and float once an
 * activity is complete.
 */
export interface Activity {
  uid: number;
  projectUid: number;
  /** Null when the file does not say, or names a WBS node it does not have. */
  wbsUid: number | null;
  /** Null when the file does not have the calendar. */
  calendarUid: number | null;
  /** Activity ID, such as "A1000". Unique within its project. */
  activityId: string;
  /** Activity Name. */
  name: string;
  type: ActivityType;
  status: ActivityStatus;

  /**
   * Start, as P6's Start column shows it: the actual start once there is one, otherwise the
   * remaining early start, the early start, and failing all of those the planned start.
   */
  start: Date | null;
  /**
   * Finish, as P6's Finish column shows it: the actual finish once there is one, otherwise the
   * remaining early finish, the early finish, and failing all of those the planned finish.
   * A milestone has the same moment for start and finish; P6's table then shows only the one
   * that fits the kind of milestone and leaves the other blank, which is for the screen to do.
   */
  finish: Date | null;
  /** Planned Start. P6 moves it with the early start until the activity starts. */
  plannedStart: Date | null;
  plannedFinish: Date | null;
  actualStart: Date | null;
  actualFinish: Date | null;
  /**
   * Early Start. For an activity that is complete this is where P6's forward pass put it (often
   * the data date), not when it happened.
   */
  earlyStart: Date | null;
  earlyFinish: Date | null;
  lateStart: Date | null;
  lateFinish: Date | null;
  /** Remaining Early Start: when the work still to do can begin. Empty once complete. */
  remainingEarlyStart: Date | null;
  remainingEarlyFinish: Date | null;
  remainingLateStart: Date | null;
  remainingLateFinish: Date | null;
  /** Expected Finish, when the planner entered one. */
  expectedFinish: Date | null;
  suspendDate: Date | null;
  resumeDate: Date | null;
  /** External Early Start: left by a relationship from a project that was not imported; it acts as a constraint. */
  externalEarlyStart: Date | null;
  externalLateFinish: Date | null;
  primaryConstraint: Constraint | null;
  secondaryConstraint: Constraint | null;

  /** Original Duration (Planned Duration in P6 EPPM), in hours. */
  originalDurationHours: number;
  originalDurationDays: number;
  remainingDurationHours: number;
  remainingDurationDays: number;
  /**
   * Actual Duration. The file does not store it: it is the working time on the activity's
   * calendar from the actual start to the actual finish, or to the data date while in progress,
   * less any time between suspend and resume. Zero before the activity starts.
   */
  actualDurationHours: number;
  actualDurationDays: number;
  /** At Completion Duration: actual plus remaining. */
  atCompletionDurationHours: number;
  atCompletionDurationDays: number;
  /** Total Float. Null where P6 leaves it empty, as it does for completed activities. */
  totalFloatHours: number | null;
  totalFloatDays: number | null;
  freeFloatHours: number | null;
  freeFloatDays: number | null;

  percentCompleteType: PercentCompleteType;
  /**
   * Activity % Complete, 0 to 100, by the activity's percent-complete type: the physical percent
   * as entered, the share of the original duration no longer remaining, or actual units over
   * at-completion units.
   */
  percentComplete: number;

  /**
   * Critical, by the project's own definition: total float at or below the threshold, or on the
   * longest path. Never true for a completed activity.
   */
  critical: boolean;
  /** P6's Longest Path flag, whichever definition the project uses. */
  longestPath: boolean;
  /** Float Path number (1 is the most critical), when P6 calculated multiple float paths. */
  floatPath: number | null;
  /** Position along that float path. */
  floatPathOrder: number | null;

  /** Budgeted Labor Units (Planned in P6 EPPM), in hours. */
  budgetedLaborUnits: number;
  actualLaborUnits: number;
  remainingLaborUnits: number;
  budgetedNonlaborUnits: number;
  actualNonlaborUnits: number;
  remainingNonlaborUnits: number;
}

export type RelationshipType = 'FS' | 'SS' | 'FF' | 'SF';

export interface Relationship {
  uid: number;
  predecessorUid: number;
  successorUid: number;
  /** Differs from the successor's project when the relationship links two projects of the file. */
  predecessorProjectUid: number;
  type: RelationshipType;
  /** Negative for a lead. */
  lagHours: number;
  /** Lag in days of the predecessor's calendar, the calendar P6 converts lag with. */
  lagDays: number;
  /**
   * Whether this relationship decides the successor's early dates: its free float is zero or
   * negative. P6 does not export its Driving flag, so this is worked out from the dates and
   * calendars in the file; `deriveRelationshipValues` in src/schedule documents the rule and how
   * it was checked against P6's longest path. False whenever `freeFloatHours` is null.
   */
  driving: boolean;
  /**
   * Relationship Free Float: the working time on the successor's calendar between the earliest
   * start this relationship allows the successor and the early start the successor has.
   * Negative when the successor is earlier than the relationship allows, as after a constraint
   * or an out-of-sequence start. Null when either activity lacks the dates to work it out.
   */
  freeFloatHours: number | null;
}

/** A stretch of working time in a day, in minutes after midnight; `finish` 1440 is the end of the day. */
export interface WorkPeriod {
  start: number;
  finish: number;
}

export interface CalendarException {
  /** The day, at midnight. */
  date: Date;
  /** Working time on that day, earliest first; empty for a day off. */
  work: WorkPeriod[];
}

export type CalendarType = 'global' | 'project' | 'resource';

export interface Calendar {
  uid: number;
  name: string;
  type: CalendarType;
  /** The project a project calendar belongs to. */
  projectUid: number | null;
  /** The global calendar whose holidays and exceptions this one inherits. */
  baseCalendarUid: number | null;
  /** The database's default calendar. */
  isDefault: boolean;
  /**
   * The hours P6 counts as one day when it shows a duration on this calendar in days. It is a
   * setting of the calendar, not a property of its working week, and the two can disagree.
   */
  hoursPerDay: number;
  /** Working time for each day of the week, earliest first; index 0 is Sunday. */
  week: WorkPeriod[][];
  /**
   * Days that differ from the weekly pattern, in date order. The exceptions inherited from
   * `baseCalendarUid` are not repeated here; they apply on every day this list does not name.
   */
  exceptions: CalendarException[];
}

export type ResourceType = 'labor' | 'nonlabor' | 'material';

export interface Resource {
  uid: number;
  parentUid: number | null;
  /** Resource ID, such as "CRANE-01". */
  resourceId: string;
  name: string;
  type: ResourceType;
  calendarUid: number | null;
  /** Unit of measure of a material resource, such as "m3"; null for labor and nonlabor, which are in hours. */
  unitOfMeasure: string | null;
}

export interface Role {
  uid: number;
  parentUid: number | null;
  /** Role ID. */
  roleId: string;
  name: string;
}

/** A resource or role assigned to an activity. */
export interface Assignment {
  uid: number;
  projectUid: number;
  activityUid: number;
  /** Null for an assignment to a role alone. */
  resourceUid: number | null;
  roleUid: number | null;
  type: ResourceType;
  /** Budgeted Units (Planned in P6 EPPM): hours, or the resource's unit of measure for material. */
  budgetedUnits: number;
  /** Actual Units, regular and overtime together. */
  actualUnits: number;
  remainingUnits: number;
  /** At Completion Units: actual plus remaining. */
  atCompletionUnits: number;
  /** Costs are in the base currency named in the header. */
  budgetedCost: number;
  actualCost: number;
  remainingCost: number;
  atCompletionCost: number;
  plannedStart: Date | null;
  plannedFinish: Date | null;
  actualStart: Date | null;
  actualFinish: Date | null;
  remainingEarlyStart: Date | null;
  remainingEarlyFinish: Date | null;
}

/** An activity code: a column a planner groups and filters activities by. */
export interface ActivityCode {
  uid: number;
  name: string;
  scope: 'global' | 'eps' | 'project';
  /** The project a project-scoped code belongs to. */
  projectUid: number | null;
  /** Parents before children and siblings in P6's order. */
  values: ActivityCodeValue[];
  /** The value each activity has, by activity uid. An activity has at most one value of a code. */
  assignments: Map<number, ActivityCodeValue>;
}

export interface ActivityCodeValue {
  uid: number;
  parentUid: number | null;
  /** The short value a planner picks, such as "ELEC". */
  code: string;
  description: string;
}

export type UserFieldSubject = 'project' | 'wbs' | 'activity' | 'resource' | 'assignment';

export type UserFieldType = 'text' | 'date' | 'number' | 'integer' | 'cost' | 'indicator';

/** An indicator is one of P6's four coloured marks. */
export type UserFieldValue = string | number | Date;

/** A user-defined field: a column the planners added themselves. */
export interface UserField {
  uid: number;
  subject: UserFieldSubject;
  /** The column title. */
  label: string;
  type: UserFieldType;
  /**
   * Values by the uid of the project, WBS node, activity, resource or assignment they belong to:
   * a string for text ('red', 'yellow', 'green' or 'blue' for an indicator), a Date for a date,
   * a number otherwise.
   */
  values: Map<number, UserFieldValue>;
}

/** A notebook entry. */
export interface Note {
  subject: 'activity' | 'wbs';
  subjectUid: number;
  /** The notebook topic, such as "Constraints". */
  topic: string;
  /** The entry as P6 stores it, which is HTML. Untrusted: sanitize before showing it. */
  html: string;
  /** The same entry as plain text, one line per paragraph. */
  text: string;
}

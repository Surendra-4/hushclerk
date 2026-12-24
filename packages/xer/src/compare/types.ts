/**
 * What changed between an earlier and a later version of a schedule. Everything here is plain
 * data (objects, arrays, Dates, numbers, strings), so a comparison survives postMessage.
 *
 * Matching. Activities are matched by Activity ID, never by uid, and relationships by the
 * Activity IDs of their two ends.
 *
 * Day counts. A date that moved is counted two ways, both positive when it moved later:
 *
 * - `calendarDays` is the day of the later date minus the day of the earlier one, with the times
 *   of day left out. It is what subtracting the two dates P6 shows gives: a Friday to the
 *   following Monday is 3.
 * - `workingDays` is the working time between the two moments on the activity's calendar,
 *   divided by that calendar's hours per day, which is how P6 turns a variance into days: Friday
 *   17:00 to Monday 17:00 is 1 on a five-day calendar. The calendar is the one the activity has in
 *   the later version, read from the later file with its holidays and exceptions. Null when the
 *   later file does not have that calendar.
 */

import type { ActivityStatus, ActivityType, Constraint, Project, RelationshipType } from '../model/types';

export interface CompareOptions {
  /**
   * The project of the earlier file to compare. Leave it out to have the project chosen that
   * shares the most Activity IDs with the later one, which is the only choice in a file of one.
   */
  earlierProject?: Project;
  /** The project of the later file to compare; chosen the same way when left out. */
  laterProject?: Project;
}

export interface ScheduleComparison {
  /** The project that was compared in the earlier file. */
  earlier: ComparedProject;
  /** The project that was compared in the later file. */
  later: ComparedProject;
  /**
   * How far the data date moved, with working days on the later project's default calendar.
   * Null when either version records no data date.
   */
  dataDateMoved: DayCount | null;
  /**
   * How far the project's finish moved, with working days on the later project's default
   * calendar. Null when either version has no activity with a finish.
   */
  finishSlip: DayCount | null;
  /**
   * True when the later file has calendars whose working time could not be read. The reader
   * assumes a standard week for those and does not say which they are, so `workingDays` of
   * activities on them are estimates. `calendarDays` are exact either way.
   */
  workingDaysApproximate: boolean;
  activities: {
    /** In the later version only, by Activity ID. */
    added: ListedActivity[];
    /** In the earlier version only, by Activity ID. */
    deleted: ListedActivity[];
    /** In both versions with at least one difference, by Activity ID. */
    changed: ChangedActivity[];
  };
  relationships: {
    /** By predecessor, then successor. */
    added: ListedRelationship[];
    removed: ListedRelationship[];
    changed: ChangedRelationship[];
  };
  counts: ChangeCounts;
}

export interface ComparedProject {
  /** The project's uid in its own file. */
  uid: number;
  projectId: string;
  name: string;
  dataDate: Date | null;
  /** The latest finish among the project's activities, as P6 shows it on the project's own band. */
  finish: Date | null;
  activityCount: number;
  /** Activities by status. */
  notStarted: number;
  inProgress: number;
  completed: number;
  criticalCount: number;
  relationshipCount: number;
}

export interface DayCount {
  calendarDays: number;
  workingDays: number | null;
}

/** An activity that is in one version only. */
export interface ListedActivity {
  /** Its uid in the file that has it. */
  uid: number;
  activityId: string;
  name: string;
  /** Start and Finish as P6 shows them. */
  start: Date | null;
  finish: Date | null;
}

export interface ChangedActivity {
  activityId: string;
  /** Activity Name in the later version. */
  name: string;
  /** The activity's uid in the earlier file, for looking up the rest of it there. */
  earlierUid: number;
  /** The activity's uid in the later file. */
  laterUid: number;
  /** Only the fields that differ are present. */
  changes: ActivityChanges;
}

export interface ActivityChanges {
  /** Start as P6 shows it: the actual start once there is one, otherwise the early start. */
  start?: DateChange;
  /** Finish as P6 shows it: the actual finish once there is one, otherwise the early finish. */
  finish?: DateChange;
  originalDuration?: ValueChange<Duration>;
  remainingDuration?: ValueChange<Duration>;
  /** Null on the side where P6 shows no float, as it does once an activity is complete. */
  totalFloat?: ValueChange<Duration | null>;
  /** Activity % Complete, 0 to 100. */
  percentComplete?: ValueChange<number>;
  status?: ValueChange<ActivityStatus>;
  /** Calendar names; null where the file does not have the activity's calendar. */
  calendar?: ValueChange<string | null>;
  primaryConstraint?: ValueChange<Constraint | null>;
  secondaryConstraint?: ValueChange<Constraint | null>;
  name?: ValueChange<string>;
  /**
   * WBS codes as P6 shows them; null where the file does not say. Reported when the activity
   * moved to another node or its node's code changed below the project level: a project that
   * was only renamed between the versions changes every code and is not reported.
   */
  wbs?: ValueChange<string | null>;
  type?: ValueChange<ActivityType>;
  /** `after` true: became critical. `after` false: is no longer critical. */
  critical?: ValueChange<boolean>;
}

export type ActivityField = keyof ActivityChanges;

export interface ValueChange<T> {
  /** The value in the earlier version. */
  before: T;
  /** The value in the later version. */
  after: T;
}

export interface DateChange extends ValueChange<Date | null> {
  /** How far the date moved; null when either version has no date. */
  slip: DayCount | null;
}

/** Working time as P6 stores it, and in days of the activity's calendar as P6 shows it. */
export interface Duration {
  hours: number;
  days: number;
}

/** The two ends of a relationship. */
export interface RelationshipEnds {
  /** Activity ID of the predecessor. */
  predecessorId: string;
  /** Activity ID of the successor, which is in the compared project. */
  successorId: string;
  /** Project ID of the predecessor's project when that is another project of the file; otherwise null. */
  predecessorProjectId: string | null;
}

export interface RelationshipValues {
  type: RelationshipType;
  /** Negative for a lead. */
  lagHours: number;
  /** Lag in days of the predecessor's calendar. */
  lagDays: number;
}

/** A relationship that is in one version only. */
export interface ListedRelationship extends RelationshipEnds, RelationshipValues {}

/** A relationship between the same two activities whose type or lag differs. */
export interface ChangedRelationship extends RelationshipEnds, ValueChange<RelationshipValues> {}

export interface ChangeCounts {
  activitiesAdded: number;
  activitiesDeleted: number;
  activitiesChanged: number;
  /** Activities in both versions without a difference in any compared field. */
  activitiesUnchanged: number;
  /** For each compared field, the number of activities in which it differs. */
  fields: Record<ActivityField, number>;
  becameCritical: number;
  noLongerCritical: number;
  /** Activities whose finish is later than it was, and earlier than it was. */
  finishLater: number;
  finishEarlier: number;
  relationshipsAdded: number;
  relationshipsRemoved: number;
  relationshipsChanged: number;
  relationshipsUnchanged: number;
}

import type { Activity, Project, Relationship, ScheduleOptions } from '../model/types';
import type { CalendarSet } from './calendar-set';
import { createContinuousCalendar, type WorkCalendar } from './work-calendar';

const STANDARD_HOURS_PER_DAY = 8;
/** Float under a thousandth of an hour is noise of the calendar arithmetic, not float. */
const TOLERANCE_HOURS = 1e-3;

/** What the free float of relationships is worked out from. */
export interface RelationshipContext {
  /** Every activity of the file, by uid. */
  activities: ReadonlyMap<number, Activity>;
  /** Every project of the file, by uid. */
  projects: ReadonlyMap<number, Project>;
  calendars: CalendarSet;
  /** P6's own Relationship Early Finish dates (`aref`), for the relationships whose rows carry one. */
  earlyFinish: ReadonlyMap<Relationship, Date>;
}

function time(date: Date | null): number | null {
  return date === null ? null : date.getTime();
}

function later(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  return b === null ? a : Math.max(a, b);
}

/**
 * The moment a relationship releases its successor: the predecessor's early finish (FS, FF) or
 * early start (SS, SF) plus the lag, counted on the lag calendar the project was scheduled with.
 * It bounds the successor's start for FS and SS, and its finish for FF and SF.
 *
 * A predecessor that has progressed is treated the way P6's own figures show it to be:
 *
 * - Lag from a finished predecessor, and start lag from one in progress, counts from the actual
 *   date. In the files compared, P6 does that whatever the project's "start-to-start lag from
 *   early start" option says.
 * - Unless the project is scheduled by actual dates, the release is never earlier than the early
 *   date P6 gave the predecessor: the data date, or later when retained logic holds a finished
 *   activity behind an unfinished predecessor. Where P6 left a finished activity's early dates
 *   empty, the data date stands in.
 */
function releaseBound(
  relationship: Relationship,
  predecessor: Activity,
  dataDate: Date | null,
  lagCalendar: WorkCalendar,
  options: ScheduleOptions | null,
): number | null {
  const fromFinish = relationship.type === 'FS' || relationship.type === 'FF';
  const early = time(fromFinish ? predecessor.earlyFinish : predecessor.earlyStart);
  const hasHappened = predecessor.status === 'completed' || (predecessor.status === 'inProgress' && !fromFinish);
  if (!hasHappened) return early === null ? null : lagCalendar.addHours(early, relationship.lagHours);

  const actual = time(fromFinish ? predecessor.actualFinish : predecessor.actualStart);
  const lagged = actual === null ? null : lagCalendar.addHours(actual, relationship.lagHours);
  if (options?.outOfSequence === 'actualDates') return lagged ?? early;
  return later(early ?? time(dataDate), lagged);
}

/**
 * Sets `lagDays`, `freeFloatHours` and `driving` on every relationship of a project.
 *
 * Each relationship implies an early start for its successor: the release moment itself for FS
 * and SS; for FF and SF, which bound the finish, the release moment less the successor's
 * remaining duration. P6 8 and later write that implied start into the file (`aref`), and it is
 * used as it is; for older files and files from other tools it is recomputed, see `releaseBound`.
 * Relationship free float is the working time, on the successor's calendar, from the implied
 * start to the early start P6 gave the successor. The relationship drives when there is none,
 * which also makes a predecessor finishing on Friday evening drive a Monday morning start.
 *
 * P6 does not export its Driving flag, so the rule was fitted to what it does export, the
 * Longest Path flag: walking back from a project's last activity along the relationships that
 * drive by this rule has to arrive at the activities P6 flagged. On the largest exports of real
 * projects in the corpus it does so exactly (tests/corpus.test.ts), and over all the corpus's
 * flagged schedules it misses about 2 flagged activities in 100, nearly all of them in one
 * schedule whose dates contradict its own calendar. That fit decided three things that are not
 * obvious:
 *
 * - The comparison is the same whatever the status: P6 gives early dates to activities in
 *   progress (where the remaining work can start) and to finished ones, and its longest path
 *   runs through them.
 * - Negative float drives. The successor is then earlier than the relationship allows, by a
 *   constraint, an out-of-sequence start or progress override, and P6 still follows the link.
 * - When several predecessors release the successor at different moments inside one non-working
 *   gap of its calendar, they all drive.
 *
 * Known limits. The recomputation (not P6's own figure) ignores resource levelling, the resource
 * calendars of resource dependent activities, and suspend and resume dates; where the corpus has
 * both, it disagrees with P6's figure on the driving flag of about 3 relationships in 1,000. A
 * schedule that was not rescheduled after its calendars or logic changed has dates that
 * contradict each other, and no rule can drive through that. Float is null when either activity
 * lacks the dates.
 */
export function deriveRelationshipValues(project: Project, context: RelationshipContext): void {
  const { activities, projects, calendars } = context;
  const options = project.scheduleOptions;
  const defaultCalendar = calendars.work(project.defaultCalendarUid);
  const continuous = createContinuousCalendar();

  for (const relationship of project.relationships) {
    const predecessor = activities.get(relationship.predecessorUid);
    const successor = activities.get(relationship.successorUid);
    if (predecessor === undefined || successor === undefined) continue;

    const predecessorProject = projects.get(predecessor.projectUid);
    const predecessorDefault = predecessorProject?.defaultCalendarUid ?? null;
    relationship.lagDays =
      relationship.lagHours /
      (calendars.hoursPerDay(predecessor.calendarUid) ?? calendars.hoursPerDay(predecessorDefault) ?? STANDARD_HOURS_PER_DAY);

    const successorStart = time(successor.earlyStart);
    if (successorStart === null) continue;
    const successorCalendar = calendars.work(successor.calendarUid) ?? defaultCalendar ?? continuous;

    let impliedStart = time(context.earlyFinish.get(relationship) ?? null);
    if (impliedStart === null) {
      const predecessorCalendar = calendars.work(predecessor.calendarUid) ?? calendars.work(predecessorDefault) ?? continuous;
      const lagCalendar =
        options?.lagCalendar === 'successor'
          ? successorCalendar
          : options?.lagCalendar === 'twentyFourHour'
            ? continuous
            : options?.lagCalendar === 'projectDefault'
              ? (defaultCalendar ?? continuous)
              : predecessorCalendar;
      const bound = releaseBound(relationship, predecessor, predecessorProject?.dataDate ?? null, lagCalendar, options);
      const boundsFinish = relationship.type === 'FF' || relationship.type === 'SF';
      impliedStart =
        bound === null || !boundsFinish ? bound : successorCalendar.addHours(bound, -successor.remainingDurationHours);
    }
    if (impliedStart === null) continue;

    const freeFloat = successorCalendar.hoursBetween(impliedStart, successorStart);
    relationship.freeFloatHours = Math.abs(freeFloat) < TOLERANCE_HOURS ? 0 : Math.round(freeFloat * 1e6) / 1e6;
    relationship.driving = relationship.freeFloatHours <= 0;
  }
}

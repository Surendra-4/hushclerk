import type { Activity, Project } from '../model/types';

/**
 * One row of the activity table. Rows refer to the project's own arrays by position, so an
 * outline is small and can be sent on its own.
 */
export type OutlineRow =
  | {
      kind: 'wbs';
      /** Depth of the band: 0 for the project's root. */
      level: number;
      /** Position of the node in `project.wbs`. */
      wbsIndex: number;
      /** Earliest start and latest finish of the activities in this node and every node below it; null when there are none. */
      start: Date | null;
      finish: Date | null;
    }
  | {
      kind: 'activity';
      /** One more than the level of the WBS band the activity is under. */
      level: number;
      /** Position of the activity in `project.activities`. */
      activityIndex: number;
    };

export interface Outline {
  /** WBS bands and activities, top to bottom, as P6 lists them when grouped by WBS. */
  rows: OutlineRow[];
  /** Earliest start of all the project's activities; null when it has none with dates. */
  start: Date | null;
  /** Latest finish of all the project's activities. */
  finish: Date | null;
}

interface Span {
  start: Date | null;
  finish: Date | null;
}

function widen(span: Span, start: Date | null, finish: Date | null): void {
  if (start !== null && (span.start === null || start < span.start)) span.start = start;
  if (finish !== null && (span.finish === null || finish > span.finish)) span.finish = finish;
}

/**
 * Lays a project out as P6 does when grouped by WBS: each WBS band, then the activities directly
 * in it by Activity ID, then its child bands. Every band carries the rolled-up dates of all the
 * activities beneath it, and the outline those of the whole project. Dates are each activity's
 * `start` and `finish`.
 *
 * An activity without a WBS node in the file is listed under the root band.
 */
export function buildOutline(project: Project): Outline {
  const { wbs, activities } = project;
  const wbsIndexOf = new Map<number, number>();
  for (let i = 0; i < wbs.length; i++) wbsIndexOf.set(wbs[i].uid, i);

  const spans: Span[] = wbs.map(() => ({ start: null, finish: null }));
  const whole: Span = { start: null, finish: null };
  const activitiesIn: number[][] = wbs.map(() => []);
  const withoutBand: number[] = [];
  for (let i = 0; i < activities.length; i++) {
    const activity = activities[i];
    widen(whole, activity.start, activity.finish);
    const wbsIndex = activity.wbsUid === null ? undefined : wbsIndexOf.get(activity.wbsUid);
    const band = wbsIndex ?? (wbs.length > 0 ? 0 : undefined);
    if (band === undefined) {
      withoutBand.push(i);
    } else {
      activitiesIn[band].push(i);
      widen(spans[band], activity.start, activity.finish);
    }
  }
  // Nodes are listed parents first, so walking backwards has each node complete before it is
  // added to its parent.
  for (let i = wbs.length - 1; i > 0; i--) {
    const parentUid = wbs[i].parentUid;
    const parentIndex = parentUid === null ? undefined : wbsIndexOf.get(parentUid);
    if (parentIndex !== undefined) widen(spans[parentIndex], spans[i].start, spans[i].finish);
  }

  const byActivityId = (a: number, b: number): number => compareIds(activities[a], activities[b]) || a - b;
  const rows: OutlineRow[] = [];
  for (const activityIndex of withoutBand.sort(byActivityId)) rows.push({ kind: 'activity', level: 0, activityIndex });
  for (let wbsIndex = 0; wbsIndex < wbs.length; wbsIndex++) {
    const { level } = wbs[wbsIndex];
    rows.push({ kind: 'wbs', level, wbsIndex, start: spans[wbsIndex].start, finish: spans[wbsIndex].finish });
    for (const activityIndex of activitiesIn[wbsIndex].sort(byActivityId)) {
      rows.push({ kind: 'activity', level: level + 1, activityIndex });
    }
  }
  return { rows, start: whole.start, finish: whole.finish };
}

/** Activity IDs sort as plain text, which is how P6 sorts them: "A1000" before "A200". */
function compareIds(a: Activity, b: Activity): number {
  return a.activityId < b.activityId ? -1 : a.activityId > b.activityId ? 1 : 0;
}

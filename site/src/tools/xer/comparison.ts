/**
 * What the screen needs from the engine's comparison of two versions: the sentences' figures, the
 * earlier dates to draw behind each bar, and the table of changes in the order it is shown.
 */
import { sortByFinishSlip } from '@odt/xer';
import type { Outline, Project, ScheduleComparison } from '@odt/xer';
import type { ChangeRow, ComparisonSummary, EarlierDates } from './protocol';

export interface Comparison {
  /** The engine's own comparison, which the Excel export writes out in full. */
  result: ScheduleComparison;
  summary: ComparisonSummary;
  /** The earlier dates of each activity that both versions have, by its uid in the later one. */
  earlierOf: Map<number, EarlierDates>;
  /** The earliest and latest of those dates under each band, by the band's `wbsIndex`. */
  earlierOfBand: Map<number, EarlierDates>;
  /** Activities whose finish moved, the largest slip first; then those added; then those deleted. */
  changes: ChangeRow[];
}

function time(date: Date | null): number | null {
  return date === null ? null : date.getTime();
}

function widen(span: EarlierDates, { start, finish }: EarlierDates): void {
  if (start !== null && (span.start === null || start < span.start)) span.start = start;
  if (finish !== null && (span.finish === null || finish > span.finish)) span.finish = finish;
}

/**
 * Prepares a comparison for the screen. `project` is the later of the two versions, the one on
 * show, and `outline` is its outline.
 */
export function buildComparison(result: ScheduleComparison, project: Project, outline: Outline): Comparison {
  const { added, deleted, changed } = result.activities;
  const addedUids = new Set(added.map((activity) => activity.uid));
  const changedByUid = new Map(changed.map((activity) => [activity.laterUid, activity]));

  // An activity that both versions have and that did not move has its earlier bar exactly behind
  // its present one.
  const earlierOf = new Map<number, EarlierDates>();
  for (const activity of project.activities) {
    if (addedUids.has(activity.uid)) continue;
    const changes = changedByUid.get(activity.uid)?.changes;
    earlierOf.set(activity.uid, {
      start: time(changes?.start === undefined ? activity.start : changes.start.before),
      finish: time(changes?.finish === undefined ? activity.finish : changes.finish.before),
    });
  }

  const earlierOfBand = new Map<number, EarlierDates>();
  const whole: EarlierDates = { start: null, finish: null };
  const outlineIndexOf = new Map<number, number>();
  // The `wbsIndex` of the band at each level above the row being looked at.
  const above: number[] = [];
  outline.rows.forEach((entry, outlineIndex) => {
    if (entry.kind === 'wbs') {
      above.length = entry.level;
      above.push(entry.wbsIndex);
      return;
    }
    const { uid } = project.activities[entry.activityIndex];
    outlineIndexOf.set(uid, outlineIndex);
    const dates = earlierOf.get(uid);
    if (dates === undefined) return;
    widen(whole, dates);
    for (const wbsIndex of above) {
      let span = earlierOfBand.get(wbsIndex);
      if (span === undefined) {
        span = { start: null, finish: null };
        earlierOfBand.set(wbsIndex, span);
      }
      widen(span, dates);
    }
  });

  // The table lists the activities the sentence above it counts: those whose finish is not what it
  // was. One that changed in another way, a start alone say, is told apart by its earlier bar.
  const changes: ChangeRow[] = [];
  for (const activity of sortByFinishSlip(changed)) {
    const { finish } = activity.changes;
    if (finish === undefined) continue;
    changes.push({
      kind: 'moved',
      activityId: activity.activityId,
      name: activity.name,
      finishBefore: time(finish.before),
      finishAfter: time(finish.after),
      movedDays: finish.slip === null ? null : finish.slip.calendarDays,
      outlineIndex: outlineIndexOf.get(activity.laterUid) ?? null,
    });
  }
  for (const activity of added) {
    changes.push({
      kind: 'added',
      activityId: activity.activityId,
      name: activity.name,
      finishBefore: null,
      finishAfter: time(activity.finish),
      movedDays: null,
      outlineIndex: outlineIndexOf.get(activity.uid) ?? null,
    });
  }
  for (const activity of deleted) {
    changes.push({
      kind: 'deleted',
      activityId: activity.activityId,
      name: activity.name,
      finishBefore: time(activity.finish),
      finishAfter: null,
      movedDays: null,
      outlineIndex: null,
    });
  }

  return {
    result,
    summary: {
      earlier: {
        projectId: result.earlier.projectId,
        dataDate: time(result.earlier.dataDate),
        finish: time(result.earlier.finish),
      },
      later: { projectId: result.later.projectId, dataDate: time(result.later.dataDate), finish: time(result.later.finish) },
      finishSlip: result.finishSlip,
      workingDaysApproximate: result.workingDaysApproximate,
      matched: result.counts.activitiesChanged + result.counts.activitiesUnchanged,
      finishLater: result.counts.finishLater,
      finishEarlier: result.counts.finishEarlier,
      added: added.length,
      deleted: deleted.length,
      changeCount: changes.length,
      earlierStart: whole.start,
      earlierFinish: whole.finish,
    },
    earlierOf,
    earlierOfBand,
    changes,
  };
}

import type { Activity } from '../../model/types';

/** What a bar stands for, which decides its colour. */
type BarRole = 'actual' | 'remaining' | 'critical';

/** What is drawn in the chart for one activity. */
export type GanttMark =
  | { kind: 'bar'; role: BarRole; x: number; width: number }
  | { kind: 'milestone'; x: number; critical: boolean };

/** A bar is never drawn narrower than this, so that a one-day activity shows in a five-year chart. */
export const NARROWEST_BAR = 1.2;

function bar(role: BarRole, from: number, to: number): GanttMark {
  return { kind: 'bar', role, x: from, width: Math.max(to - from, NARROWEST_BAR) };
}

/**
 * The marks of one activity, with `toX` turning a model time into a position in the chart.
 *
 * A milestone is a diamond: at its start for a start milestone, at its finish for a finish
 * milestone. Any other activity is a bar from its Start to its Finish as P6 shows them. Work that
 * is done is one colour and work to do another, as in P6's own bars: a completed activity is all
 * done; one in progress is done from its actual start to the data date and to do from where its
 * remaining work begins; what is to do is in the critical colour when the activity is critical.
 * An activity without dates has no marks.
 */
export function activityMarks(activity: Activity, dataDate: Date | null, toX: (time: number) => number): GanttMark[] {
  const start = (activity.start ?? activity.finish)?.getTime();
  const finish = (activity.finish ?? activity.start)?.getTime();
  if (start === undefined || finish === undefined) return [];

  if (activity.type === 'startMilestone') return [{ kind: 'milestone', x: toX(start), critical: activity.critical }];
  if (activity.type === 'finishMilestone') return [{ kind: 'milestone', x: toX(finish), critical: activity.critical }];

  const toDo: BarRole = activity.critical ? 'critical' : 'remaining';
  if (activity.status === 'completed') return [bar('actual', toX(start), toX(finish))];
  if (activity.status === 'notStarted' || dataDate === null) return [bar(toDo, toX(start), toX(finish))];

  const done = Math.min(Math.max(dataDate.getTime(), start), finish);
  const resume = Math.min(Math.max(activity.remainingEarlyStart?.getTime() ?? done, done), finish);
  const marks: GanttMark[] = [];
  if (done > start) marks.push(bar('actual', toX(start), toX(done)));
  if (finish > resume || marks.length === 0) marks.push(bar(toDo, toX(resume), toX(finish)));
  return marks;
}

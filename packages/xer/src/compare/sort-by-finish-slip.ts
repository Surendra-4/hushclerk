import type { ChangedActivity, DayCount } from './types';

/**
 * The changed activities ordered by how far their finish moved, the largest slip first: what
 * finishes latest against the earlier version leads, what finishes soonest ends the measured
 * ones. An activity whose finish did not move counts as 0 and sorts between the two. Activities
 * whose slip cannot be counted in `unit` come last: a finish that one version does not have, or
 * working days without a calendar. Equal slips are in Activity ID order.
 *
 * Returns a new array; `changed` is left as it is.
 */
export function sortByFinishSlip(
  changed: readonly ChangedActivity[],
  unit: keyof DayCount = 'calendarDays',
): ChangedActivity[] {
  const slipOf = (activity: ChangedActivity): number | null => {
    const finish = activity.changes.finish;
    if (finish === undefined) return 0;
    return finish.slip === null ? null : finish.slip[unit];
  };
  return changed
    .map((activity) => ({ activity, slip: slipOf(activity) }))
    .sort((a, b) => {
      if (a.slip === null || b.slip === null) {
        if (a.slip !== b.slip) return a.slip === null ? 1 : -1;
      } else if (a.slip !== b.slip) {
        return b.slip - a.slip;
      }
      return a.activity.activityId < b.activity.activityId ? -1 : a.activity.activityId > b.activity.activityId ? 1 : 0;
    })
    .map((entry) => entry.activity);
}

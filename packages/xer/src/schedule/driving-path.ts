import type { XerIndex } from '../model/file-index';
import type { Activity, Project, Relationship } from '../model/types';

/** Where a driving path ends: at one activity, or at the last activities of a project. */
export type DrivingPathTarget = { activityUid: number } | { projectUid: number };

export interface DrivingPath {
  /** The activities the path leads to: the one asked for, or the project's last. */
  targetUids: number[];
  /** Every activity on the path, the targets included, earliest start first. */
  activityUids: number[];
  /** The driving relationships that join them. */
  relationshipUids: number[];
}

function startTime(activity: Activity): number {
  return (activity.earlyStart ?? activity.start)?.getTime() ?? Number.POSITIVE_INFINITY;
}

function finishTime(activity: Activity): number {
  return (activity.earlyFinish ?? activity.finish)?.getTime() ?? Number.NEGATIVE_INFINITY;
}

/**
 * The activities a project's longest path ends at: those still to be done whose early finish is
 * the project's Scheduled Finish. A resource dependent activity can finish later than that on
 * its resource's calendar without P6 counting it as the end, which is why the latest early
 * finish is only the fallback, for files that carry no Scheduled Finish or have nothing on it.
 * Level of effort and WBS summary activities are passed over: their dates echo other activities'.
 */
function lastActivities(project: Project): Activity[] {
  const open = project.activities.filter(
    (activity) => activity.status !== 'completed' && activity.type !== 'levelOfEffort' && activity.type !== 'wbsSummary',
  );
  const scheduledFinish = project.scheduledFinish?.getTime();
  const onScheduledFinish = open.filter((activity) => finishTime(activity) === scheduledFinish);
  if (onScheduledFinish.length > 0) return onScheduledFinish;

  let latest = Number.NEGATIVE_INFINITY;
  for (const activity of open) latest = Math.max(latest, finishTime(activity));
  return latest === Number.NEGATIVE_INFINITY ? [] : open.filter((activity) => finishTime(activity) === latest);
}

/**
 * The driving path to an activity, or to the end of a project: the target, the predecessors
 * whose relationships drive it, the predecessors that drive those, and so on back to activities
 * that nothing drives because they start at the data date or are held by a constraint. Where
 * several relationships drive the same activity the path follows them all, so it can branch,
 * and it follows relationships into other projects of the file.
 *
 * For a project this is how P6 finds its longest path, and on activities still to be done it
 * agrees with P6's Longest Path flag; `deriveRelationshipValues` says how closely, and which
 * relationships count as driving. It parts from that flag in two places:
 *
 * - A finished activity is on the path only as a link in a chain that reaches back to work
 *   still to be done, which is what retained logic produces when a successor was finished out of
 *   sequence. Finished activities that merely sit at the data date behind the path are left
 *   out; P6 flags them in some files and not in others.
 * - A level of effort activity is on the path only when the walk reaches it; P6 also flags
 *   some that hang off the path.
 */
export function drivingPath(index: XerIndex, target: DrivingPathTarget): DrivingPath {
  let targets: Activity[];
  if ('activityUid' in target) {
    const activity = index.activities.get(target.activityUid);
    targets = activity === undefined ? [] : [activity];
  } else {
    const project = index.projects.get(target.projectUid);
    targets = project === undefined ? [] : lastActivities(project);
  }

  const reached = new Set<Activity>(targets);
  const links: Relationship[] = [];
  const pending = [...targets];
  for (let activity = pending.pop(); activity !== undefined; activity = pending.pop()) {
    for (const relationship of index.predecessors.get(activity.uid) ?? []) {
      if (!relationship.driving) continue;
      const predecessor = index.activities.get(relationship.predecessorUid);
      if (predecessor === undefined) continue;
      links.push(relationship);
      if (!reached.has(predecessor)) {
        reached.add(predecessor);
        pending.push(predecessor);
      }
    }
  }

  // Forward again from the work still to be done: what that reaches is the path proper, and the
  // finished activities it does not reach are the ones with nothing unfinished behind them.
  const onPath = new Set<Activity>(targets);
  const successorsOnPath = new Map<Activity, Activity[]>();
  for (const { predecessorUid, successorUid } of links) {
    const predecessor = index.activities.get(predecessorUid);
    const successor = index.activities.get(successorUid);
    if (predecessor === undefined || successor === undefined) continue;
    const list = successorsOnPath.get(predecessor);
    if (list === undefined) successorsOnPath.set(predecessor, [successor]);
    else list.push(successor);
  }
  const forward = [...reached].filter((activity) => activity.status !== 'completed');
  for (const activity of forward) onPath.add(activity);
  for (let activity = forward.pop(); activity !== undefined; activity = forward.pop()) {
    for (const successor of successorsOnPath.get(activity) ?? []) {
      if (!onPath.has(successor)) {
        onPath.add(successor);
        forward.push(successor);
      }
    }
  }

  const uidsOnPath = new Set<number>();
  for (const activity of onPath) uidsOnPath.add(activity.uid);
  const activities = [...onPath].sort(
    (a, b) => startTime(a) - startTime(b) || finishTime(a) - finishTime(b) || (a.activityId < b.activityId ? -1 : 1),
  );
  return {
    targetUids: targets.map((activity) => activity.uid),
    activityUids: activities.map((activity) => activity.uid),
    relationshipUids: links
      .filter((link) => uidsOnPath.has(link.predecessorUid) && uidsOnPath.has(link.successorUid))
      .map((link) => link.uid),
  };
}

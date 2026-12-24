import type { Activity, Project, XerFile } from '../model/types';
import { activityChanges } from './activity-changes';
import { chooseProjects } from './choose-projects';
import { createDayCounter } from './day-counts';
import { relationshipChanges } from './relationship-changes';
import { createVersion } from './schedule-version';
import type {
  ActivityField,
  ChangeCounts,
  ChangedActivity,
  CompareOptions,
  ComparedProject,
  ListedActivity,
  ScheduleComparison,
} from './types';

function describeProject(project: Project): ComparedProject {
  const described: ComparedProject = {
    uid: project.uid,
    projectId: project.projectId,
    name: project.name,
    dataDate: project.dataDate,
    finish: null,
    activityCount: project.activities.length,
    notStarted: 0,
    inProgress: 0,
    completed: 0,
    criticalCount: 0,
    relationshipCount: project.relationships.length,
  };
  for (const activity of project.activities) {
    described[activity.status]++;
    if (activity.critical) described.criticalCount++;
    if (activity.finish !== null && (described.finish === null || activity.finish > described.finish)) {
      described.finish = activity.finish;
    }
  }
  return described;
}

function listed(activity: Activity): ListedActivity {
  return {
    uid: activity.uid,
    activityId: activity.activityId,
    name: activity.name,
    start: activity.start,
    finish: activity.finish,
  };
}

/** Activity IDs sort as plain text, which is how P6 sorts them. */
function byActivityId(a: { activityId: string }, b: { activityId: string }): number {
  return a.activityId < b.activityId ? -1 : a.activityId > b.activityId ? 1 : 0;
}

/**
 * Compares two versions of a schedule: what was added and deleted, what changed in each activity
 * that is in both, what changed in the logic, and how far the project moved.
 *
 * `earlier` and `later` are two exports of the same project; when a file holds several projects
 * the pair to compare is chosen as `CompareOptions` describes, and the result says which it was.
 * How activities are matched and how days are counted is described with `ScheduleComparison`.
 */
export function compareSchedules(earlier: XerFile, later: XerFile, options: CompareOptions = {}): ScheduleComparison {
  const projects = chooseProjects(earlier, later, options);
  const before = createVersion(earlier, projects.earlier);
  const after = createVersion(later, projects.later);
  const days = createDayCounter(later.calendars);

  const fields: Record<ActivityField, number> = {
    start: 0,
    finish: 0,
    originalDuration: 0,
    remainingDuration: 0,
    totalFloat: 0,
    percentComplete: 0,
    status: 0,
    calendar: 0,
    primaryConstraint: 0,
    secondaryConstraint: 0,
    name: 0,
    wbs: 0,
    type: 0,
    critical: 0,
  };
  const added: ListedActivity[] = [];
  const deleted: ListedActivity[] = [];
  const changed: ChangedActivity[] = [];
  let unchanged = 0;
  let becameCritical = 0;
  let noLongerCritical = 0;
  let finishLater = 0;
  let finishEarlier = 0;

  for (const [key, activity] of after.activities) {
    const previous = before.activities.get(key);
    if (previous === undefined) {
      added.push(listed(activity));
      continue;
    }
    const changes = activityChanges(previous, activity, before, after, days);
    if (changes === undefined) {
      unchanged++;
      continue;
    }
    changed.push({
      activityId: activity.activityId,
      name: activity.name,
      earlierUid: previous.uid,
      laterUid: activity.uid,
      changes,
    });
    for (const field of Object.keys(changes) as ActivityField[]) fields[field]++;
    if (changes.critical !== undefined) {
      if (changes.critical.after) becameCritical++;
      else noLongerCritical++;
    }
    const { before: finishBefore, after: finishAfter } = changes.finish ?? { before: null, after: null };
    if (finishBefore !== null && finishAfter !== null) {
      if (finishAfter > finishBefore) finishLater++;
      else finishEarlier++;
    }
  }
  for (const [key, activity] of before.activities) {
    if (!after.activities.has(key)) deleted.push(listed(activity));
  }
  added.sort(byActivityId);
  deleted.sort(byActivityId);
  changed.sort(byActivityId);

  const relationships = relationshipChanges(before, after);
  const earlierProject = describeProject(projects.earlier);
  const laterProject = describeProject(projects.later);
  const defaultCalendarUid = projects.later.defaultCalendarUid;

  const counts: ChangeCounts = {
    activitiesAdded: added.length,
    activitiesDeleted: deleted.length,
    activitiesChanged: changed.length,
    activitiesUnchanged: unchanged,
    fields,
    becameCritical,
    noLongerCritical,
    finishLater,
    finishEarlier,
    relationshipsAdded: relationships.added.length,
    relationshipsRemoved: relationships.removed.length,
    relationshipsChanged: relationships.changed.length,
    relationshipsUnchanged: relationships.unchanged,
  };

  return {
    earlier: earlierProject,
    later: laterProject,
    dataDateMoved:
      earlierProject.dataDate === null || laterProject.dataDate === null
        ? null
        : days.between(earlierProject.dataDate, laterProject.dataDate, defaultCalendarUid),
    finishSlip:
      earlierProject.finish === null || laterProject.finish === null
        ? null
        : days.between(earlierProject.finish, laterProject.finish, defaultCalendarUid),
    workingDaysApproximate: later.warnings.some((warning) => warning.code === 'unreadable-calendars'),
    activities: { added, deleted, changed },
    relationships: { added: relationships.added, removed: relationships.removed, changed: relationships.changed },
    counts,
  };
}

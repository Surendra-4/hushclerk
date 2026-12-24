import type { RelationshipType } from '../model/types';
import type { ScheduleVersion } from './schedule-version';
import type { ChangedRelationship, ListedRelationship, RelationshipValues } from './types';

export interface RelationshipChanges {
  added: ListedRelationship[];
  removed: ListedRelationship[];
  changed: ChangedRelationship[];
  unchanged: number;
}

const TYPE_ORDER: Record<RelationshipType, number> = { FS: 0, SS: 1, FF: 2, SF: 3 };

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function byTypeThenLag(a: RelationshipValues, b: RelationshipValues): number {
  return TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || a.lagHours - b.lagHours;
}

function byEnds(a: ListedRelationship | ChangedRelationship, b: ListedRelationship | ChangedRelationship): number {
  return (
    compareText(a.predecessorId, b.predecessorId) ||
    compareText(a.successorId, b.successorId) ||
    compareText(a.predecessorProjectId ?? '', b.predecessorProjectId ?? '')
  );
}

/** One end of a relationship: the activity's matching key, and how it is named. */
interface End {
  key: string;
  activityId: string;
  /** The Project ID when the activity is in another project of the file. */
  projectId: string | null;
}

function endOf(version: ScheduleVersion, activityUid: number): End | undefined {
  const key = version.keys.get(activityUid);
  const activity = key === undefined ? undefined : version.activities.get(key);
  if (key !== undefined && activity !== undefined) return { key, activityId: activity.activityId, projectId: null };
  const outside = version.outside.get(activityUid);
  if (outside === undefined) return undefined;
  return { key: outside.activityId, activityId: outside.activityId, projectId: outside.projectId };
}

/**
 * The relationships of a version grouped by their two ends. The ends are the matching keys of
 * the two activities, which are their Activity IDs; a predecessor in another project of the file
 * is told apart by that project's Project ID.
 */
function relationshipsByEnds(version: ScheduleVersion): Map<string, ListedRelationship[]> {
  const groups = new Map<string, ListedRelationship[]>();
  for (const relationship of version.project.relationships) {
    const predecessor = endOf(version, relationship.predecessorUid);
    const successor = endOf(version, relationship.successorUid);
    if (predecessor === undefined || successor === undefined) continue;

    const ends = `${predecessor.projectId ?? ''}\u0000${predecessor.key}\u0000${successor.key}`;
    const listed: ListedRelationship = {
      predecessorId: predecessor.activityId,
      successorId: successor.activityId,
      predecessorProjectId: predecessor.projectId,
      type: relationship.type,
      lagHours: relationship.lagHours,
      lagDays: relationship.lagDays,
    };
    const group = groups.get(ends);
    if (group === undefined) groups.set(ends, [listed]);
    else group.push(listed);
  }
  return groups;
}

function values(relationship: ListedRelationship): RelationshipValues {
  return { type: relationship.type, lagHours: relationship.lagHours, lagDays: relationship.lagDays };
}

/**
 * Compares the logic of two versions.
 *
 * Two activities can be joined by more than one relationship, one of each type. Between the
 * same two activities, a relationship is first paired with the one of the same type in the other
 * version, and differs when its lag does. What is then left on both sides is paired in order of
 * type (FS, SS, FF, SF) and reported as a change of type; what is left on one side only was
 * added or removed. So FS becoming SS is one change, not a removal and an addition.
 *
 * Lag differs when either figure does: the hours P6 stores or the days it shows.
 */
export function relationshipChanges(before: ScheduleVersion, after: ScheduleVersion): RelationshipChanges {
  const result: RelationshipChanges = { added: [], removed: [], changed: [], unchanged: 0 };
  const earlierGroups = relationshipsByEnds(before);
  const laterGroups = relationshipsByEnds(after);

  const compare = (earlier: ListedRelationship, later: ListedRelationship): void => {
    if (earlier.type === later.type && earlier.lagHours === later.lagHours && earlier.lagDays === later.lagDays) {
      result.unchanged++;
      return;
    }
    result.changed.push({
      predecessorId: later.predecessorId,
      successorId: later.successorId,
      predecessorProjectId: later.predecessorProjectId,
      before: values(earlier),
      after: values(later),
    });
  };

  for (const [ends, later] of laterGroups) {
    const earlier = earlierGroups.get(ends);
    if (earlier === undefined) {
      result.added.push(...later);
      continue;
    }
    const unpairedLater = [...later];
    const unpairedEarlier: ListedRelationship[] = [];
    for (const relationship of earlier) {
      const at = unpairedLater.findIndex((candidate) => candidate.type === relationship.type);
      if (at < 0) unpairedEarlier.push(relationship);
      else compare(relationship, unpairedLater.splice(at, 1)[0]);
    }
    unpairedEarlier.sort(byTypeThenLag);
    unpairedLater.sort(byTypeThenLag);
    const pairs = Math.min(unpairedEarlier.length, unpairedLater.length);
    for (let i = 0; i < pairs; i++) compare(unpairedEarlier[i], unpairedLater[i]);
    result.removed.push(...unpairedEarlier.slice(pairs));
    result.added.push(...unpairedLater.slice(pairs));
  }
  for (const [ends, earlier] of earlierGroups) {
    if (!laterGroups.has(ends)) result.removed.push(...earlier);
  }

  result.added.sort((a, b) => byEnds(a, b) || byTypeThenLag(a, b));
  result.removed.sort((a, b) => byEnds(a, b) || byTypeThenLag(a, b));
  result.changed.sort((a, b) => byEnds(a, b) || byTypeThenLag(a.after, b.after));
  return result;
}

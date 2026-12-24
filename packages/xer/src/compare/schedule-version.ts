import type { Activity, Project, XerFile } from '../model/types';

/** Where a WBS node sits in its project. */
interface WbsPlace {
  /** The WBS code as P6 shows it, which starts with the project's own code. */
  code: string;
  /**
   * The node's short codes from below the project's root down, which stay the same when the
   * project is renamed; empty for the root itself.
   */
  path: string;
}

/** An activity of another project of the same file, as a relationship names it. */
interface OutsideActivity {
  activityId: string;
  projectId: string;
}

/** One of the two versions being compared: its project, and what a comparison looks up in it. */
export interface ScheduleVersion {
  project: Project;
  /** The project's activities by matching key, in file order. */
  activities: Map<string, Activity>;
  /** The matching key of each of the project's activities, by uid. */
  keys: Map<number, string>;
  calendarNames: Map<number, string>;
  /** By WBS uid. */
  wbsPlaces: Map<number, WbsPlace>;
  /** The activities of the file's other projects, exported or external, by uid. */
  outside: Map<number, OutsideActivity>;
}

/** Joins the parts of a key; a character that no Activity ID or WBS code holds. */
const SEPARATOR = '\u0000';

/**
 * Indexes one version for comparison. The matching key of an activity is its Activity ID.
 * Should a project repeat an Activity ID, which P6 does not allow but other tools may write, the
 * repeats are numbered, so the first is matched with the first of the other version, the second
 * with the second, and none is dropped.
 */
export function createVersion(file: XerFile, project: Project): ScheduleVersion {
  const activities = new Map<string, Activity>();
  const keys = new Map<number, string>();
  const timesSeen = new Map<string, number>();
  for (const activity of project.activities) {
    const times = (timesSeen.get(activity.activityId) ?? 0) + 1;
    timesSeen.set(activity.activityId, times);
    const key = times === 1 ? activity.activityId : `${activity.activityId}${SEPARATOR}${times}`;
    activities.set(key, activity);
    keys.set(activity.uid, key);
  }

  const calendarNames = new Map<number, string>();
  for (const calendar of file.calendars) calendarNames.set(calendar.uid, calendar.name);

  // Nodes are listed parents first, so a node's parent is placed before it.
  const wbsPlaces = new Map<number, WbsPlace>();
  for (const node of project.wbs) {
    const parent = node.parentUid === null ? undefined : wbsPlaces.get(node.parentUid);
    let path = node === project.wbs[0] ? '' : node.shortCode;
    if (parent !== undefined && parent.path !== '') path = `${parent.path}${SEPARATOR}${node.shortCode}`;
    wbsPlaces.set(node.uid, { code: node.code, path });
  }

  const outside = new Map<number, OutsideActivity>();
  for (const other of [...file.projects, ...file.externalProjects]) {
    if (other === project) continue;
    for (const activity of other.activities) {
      outside.set(activity.uid, { activityId: activity.activityId, projectId: other.projectId });
    }
  }

  return { project, activities, keys, calendarNames, wbsPlaces, outside };
}

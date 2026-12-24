import type { Activity, Calendar, Project, Relationship, Resource, WbsNode, XerFile } from './types';

/**
 * Everything in a file by uid, and each activity's relationships. Plain Maps, so an index
 * survives postMessage like the file it was built from (though building it again on the other
 * side is cheaper than sending it).
 */
export interface XerIndex {
  /** Exported and external projects alike. */
  projects: Map<number, Project>;
  /** The activities of every project of the file. */
  activities: Map<number, Activity>;
  wbs: Map<number, WbsNode>;
  calendars: Map<number, Calendar>;
  resources: Map<number, Resource>;
  /** The relationships into each activity that has any, by the activity's uid. */
  predecessors: Map<number, Relationship[]>;
  /** The relationships out of each activity that has any, by the activity's uid. */
  successors: Map<number, Relationship[]>;
}

function addTo(lists: Map<number, Relationship[]>, uid: number, relationship: Relationship): void {
  const list = lists.get(uid);
  if (list === undefined) lists.set(uid, [relationship]);
  else list.push(relationship);
}

/** Builds the lookups a screen needs to follow the `...Uid` references of a file. */
export function indexXerFile(file: XerFile): XerIndex {
  const index: XerIndex = {
    projects: new Map(),
    activities: new Map(),
    wbs: new Map(),
    calendars: new Map(),
    resources: new Map(),
    predecessors: new Map(),
    successors: new Map(),
  };
  for (const calendar of file.calendars) index.calendars.set(calendar.uid, calendar);
  for (const resource of file.resources) index.resources.set(resource.uid, resource);
  for (const project of [...file.projects, ...file.externalProjects]) {
    index.projects.set(project.uid, project);
    for (const node of project.wbs) index.wbs.set(node.uid, node);
    for (const activity of project.activities) index.activities.set(activity.uid, activity);
    for (const relationship of project.relationships) {
      addTo(index.predecessors, relationship.successorUid, relationship);
      addTo(index.successors, relationship.predecessorUid, relationship);
    }
  }
  return index;
}

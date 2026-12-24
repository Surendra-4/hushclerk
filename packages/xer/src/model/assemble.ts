import { XerError } from '../xer-error';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { USER_FIELD_INDICATORS } from './p6-codes';
import type { RawTables } from './raw-tables';
import { orderWbs, type WbsRow } from './read-wbs';
import { orderTree } from './tree-order';
import type {
  Activity,
  ActivityCode,
  Assignment,
  Calendar,
  Project,
  Relationship,
  Resource,
  Role,
  UserField,
  UserFieldSubject,
  UserFieldValue,
  WbsNode,
} from './types';

/** The parts of an XerFile that come from its tables, tied together. */
export interface Assembled {
  projects: Project[];
  externalProjects: Project[];
  calendars: Calendar[];
  resources: Resource[];
  roles: Role[];
  activityCodes: ActivityCode[];
  userFields: UserField[];
  /** P6's own Relationship Early Finish dates, for the relationships whose rows carry one. */
  relationshipEarlyFinish: Map<Relationship, Date>;
}

/** Keeps the first row of each uid, in file order, and reports the rest. */
function firstOfEachUid<T>(rows: readonly T[], uidOf: (row: T) => number, table: string, issues: Issues): Map<number, T> {
  const byUid = new Map<number, T>();
  for (const row of rows) {
    const uid = uidOf(row);
    if (byUid.has(uid)) issues.add('bad-rows', table);
    else byUid.set(uid, row);
  }
  return byUid;
}

/** Parents first; a parent the file does not have is forgotten. */
function orderByParent<T extends { uid: number; parentUid: number | null }>(items: readonly T[]): T[] {
  return orderTree(
    items,
    (item) => item.uid,
    (item) => item.parentUid,
    (item, parent) => {
      item.parentUid = parent === null ? null : parent.uid;
    },
  );
}

/**
 * Ties the collected rows into projects, checking every reference on the way: a row that points
 * at something the file does not have is either left out and reported, or has that one reference
 * cleared, so that every `...Uid` in the result can be followed.
 */
export function assemble(raw: RawTables, ids: Ids, issues: Issues): Assembled {
  const projectRows = firstOfEachUid(raw.projects, (row) => row.project.uid, 'PROJECT', issues);
  if (projectRows.size === 0) {
    throw new XerError('no-project', 'The file is a P6 export but has no project in it.');
  }
  const projects = new Map<number, Project>();
  for (const [uid, row] of projectRows) {
    row.project.scheduleOptions = raw.scheduleOptions.get(uid) ?? null;
    projects.set(uid, row.project);
  }

  const calendars = firstOfEachUid(raw.calendars, (calendar) => calendar.uid, 'CALENDAR', issues);
  for (const calendar of calendars.values()) {
    const base = calendar.baseCalendarUid;
    if (base !== null && (base === calendar.uid || !calendars.has(base))) calendar.baseCalendarUid = null;
    if (calendar.projectUid !== null && !projects.has(calendar.projectUid)) calendar.projectUid = null;
  }
  for (const project of projects.values()) {
    if (project.defaultCalendarUid !== null && !calendars.has(project.defaultCalendarUid)) {
      project.defaultCalendarUid = null;
    }
  }

  const wbs = placeWbs(raw, projectRows, issues);
  const activities = placeActivities(raw, projects, wbs, calendars, issues);
  const relationshipEarlyFinish = placeRelationships(raw, projects, activities, issues);

  const resources = placeResources(raw, calendars, issues);
  const roles = firstOfEachUid(raw.roles, (role) => role.uid, 'ROLES', issues);
  const assignments = placeAssignments(raw, projects, activities, resources, roles, issues);

  const activityCodes = placeActivityCodes(raw, projects, activities, issues);
  const userFields = placeUserFields(
    raw,
    { project: projects, wbs, activity: activities, resource: resources, assignment: assignments },
    ids,
    issues,
  );
  placeNotes(raw, projects, activities, wbs);

  // P6 flags the projects chosen for export. When it flags none, or the file has no such flag,
  // every project in the file is one.
  const anyFlagged = [...projectRows.values()].some((row) => row.exported === true);
  const exported: Project[] = [];
  const external: Project[] = [];
  for (const row of projectRows.values()) {
    (anyFlagged && row.exported !== true ? external : exported).push(row.project);
  }

  return {
    projects: exported,
    externalProjects: external,
    calendars: [...calendars.values()],
    resources: orderByParent([...resources.values()]),
    roles: orderByParent([...roles.values()]),
    activityCodes,
    userFields,
    relationshipEarlyFinish,
  };
}

function placeWbs(
  raw: RawTables,
  projectRows: ReadonlyMap<number, { project: Project; wbsSeparator: string }>,
  issues: Issues,
): Map<number, WbsNode> {
  const rowsByProject = new Map<number, WbsRow[]>();
  for (const row of firstOfEachUid(raw.wbs, (wbsRow) => wbsRow.node.uid, 'PROJWBS', issues).values()) {
    if (!projectRows.has(row.node.projectUid)) {
      issues.add('orphan-rows', 'PROJWBS');
      continue;
    }
    const rows = rowsByProject.get(row.node.projectUid);
    if (rows === undefined) rowsByProject.set(row.node.projectUid, [row]);
    else rows.push(row);
  }

  const nodes = new Map<number, WbsNode>();
  for (const [projectUid, rows] of rowsByProject) {
    const projectRow = projectRows.get(projectUid);
    if (projectRow === undefined) continue;
    const { project } = projectRow;
    project.wbs = orderWbs(rows, projectRow.wbsSeparator);
    for (const node of project.wbs) nodes.set(node.uid, node);
    // P6 has no project name column: the name is the root WBS node's.
    const root = project.wbs[0];
    if (root !== undefined && root.name !== '') project.name = root.name;
  }
  return nodes;
}

function placeActivities(
  raw: RawTables,
  projects: ReadonlyMap<number, Project>,
  wbs: ReadonlyMap<number, WbsNode>,
  calendars: ReadonlyMap<number, Calendar>,
  issues: Issues,
): Map<number, Activity> {
  const activities = new Map<number, Activity>();
  for (const activity of firstOfEachUid(raw.activities, (row) => row.uid, 'TASK', issues).values()) {
    const project = projects.get(activity.projectUid);
    if (project === undefined) {
      issues.add('orphan-rows', 'TASK');
      continue;
    }
    if (activity.wbsUid !== null && wbs.get(activity.wbsUid)?.projectUid !== project.uid) activity.wbsUid = null;
    if (activity.calendarUid !== null && !calendars.has(activity.calendarUid)) {
      activity.calendarUid = null;
      issues.add('missing-calendars', null);
    }
    project.activities.push(activity);
    activities.set(activity.uid, activity);
  }
  return activities;
}

function placeRelationships(
  raw: RawTables,
  projects: ReadonlyMap<number, Project>,
  activities: ReadonlyMap<number, Activity>,
  issues: Issues,
): Map<Relationship, Date> {
  const earlyFinish = new Map<Relationship, Date>();
  const rows = firstOfEachUid(raw.relationships, (row) => row.relationship.uid, 'TASKPRED', issues);
  for (const { relationship, earlyFinish: date } of rows.values()) {
    const predecessor = activities.get(relationship.predecessorUid);
    const successor = activities.get(relationship.successorUid);
    const project = successor === undefined ? undefined : projects.get(successor.projectUid);
    if (predecessor === undefined || project === undefined) {
      issues.add('external-relationships', null);
      continue;
    }
    // The activities say which projects the two ends are in; the row's own columns only repeat it.
    relationship.predecessorProjectUid = predecessor.projectUid;
    project.relationships.push(relationship);
    if (date !== null) earlyFinish.set(relationship, date);
  }
  return earlyFinish;
}

function placeResources(raw: RawTables, calendars: ReadonlyMap<number, Calendar>, issues: Issues): Map<number, Resource> {
  const resources = new Map<number, Resource>();
  for (const { resource, unitUid } of firstOfEachUid(raw.resources, (row) => row.resource.uid, 'RSRC', issues).values()) {
    if (resource.calendarUid !== null && !calendars.has(resource.calendarUid)) resource.calendarUid = null;
    if (resource.type === 'material' && unitUid !== null) resource.unitOfMeasure = raw.units.get(unitUid) ?? null;
    resources.set(resource.uid, resource);
  }
  return resources;
}

function placeAssignments(
  raw: RawTables,
  projects: ReadonlyMap<number, Project>,
  activities: ReadonlyMap<number, Activity>,
  resources: ReadonlyMap<number, Resource>,
  roles: ReadonlyMap<number, Role>,
  issues: Issues,
): Map<number, Assignment> {
  const assignments = new Map<number, Assignment>();
  const rows = firstOfEachUid(raw.assignments, (row) => row.assignment.uid, 'TASKRSRC', issues);
  for (const { assignment, type } of rows.values()) {
    const activity = activities.get(assignment.activityUid);
    const project = activity === undefined ? undefined : projects.get(activity.projectUid);
    if (project === undefined) {
      issues.add('orphan-rows', 'TASKRSRC');
      continue;
    }
    const resource = assignment.resourceUid === null ? undefined : resources.get(assignment.resourceUid);
    if (resource === undefined) assignment.resourceUid = null;
    if (assignment.roleUid !== null && !roles.has(assignment.roleUid)) assignment.roleUid = null;
    assignment.projectUid = project.uid;
    assignment.type = type ?? resource?.type ?? 'labor';
    project.assignments.push(assignment);
    assignments.set(assignment.uid, assignment);
  }
  return assignments;
}

function placeActivityCodes(
  raw: RawTables,
  projects: ReadonlyMap<number, Project>,
  activities: ReadonlyMap<number, Activity>,
  issues: Issues,
): ActivityCode[] {
  const codeRows = firstOfEachUid(raw.activityCodes, (row) => row.code.uid, 'ACTVTYPE', issues);
  for (const { code } of codeRows.values()) {
    if (code.projectUid !== null && !projects.has(code.projectUid)) code.projectUid = null;
  }

  const valueRows = [...firstOfEachUid(raw.activityCodeValues, (row) => row.value.uid, 'ACTVCODE', issues).values()];
  valueRows.sort((a, b) => a.sequence - b.sequence);
  const valuesByCode = new Map<ActivityCode, typeof valueRows>();
  const codeOfValue = new Map<number, { code: ActivityCode; value: (typeof valueRows)[number]['value'] }>();
  for (const row of valueRows) {
    const code = codeRows.get(row.codeUid)?.code;
    if (code === undefined) {
      issues.add('orphan-rows', 'ACTVCODE');
      continue;
    }
    const rows = valuesByCode.get(code);
    if (rows === undefined) valuesByCode.set(code, [row]);
    else rows.push(row);
    codeOfValue.set(row.value.uid, { code, value: row.value });
  }
  for (const [code, rows] of valuesByCode) code.values = orderByParent(rows.map((row) => row.value));

  const { activityUids, valueUids } = raw.codeAssignments;
  let orphans = 0;
  for (let i = 0; i < activityUids.length; i++) {
    const assigned = codeOfValue.get(valueUids[i]);
    if (assigned === undefined || !activities.has(activityUids[i])) orphans++;
    else assigned.code.assignments.set(activityUids[i], assigned.value);
  }
  issues.add('orphan-rows', 'TASKACTV', orphans);

  return [...codeRows.values()].sort((a, b) => a.sequence - b.sequence).map((row) => row.code);
}

function placeUserFields(
  raw: RawTables,
  subjects: Record<UserFieldSubject, ReadonlyMap<number, unknown>>,
  ids: Ids,
  issues: Issues,
): UserField[] {
  const fields = firstOfEachUid(raw.userFields, (field) => field.uid, 'UDFTYPE', issues);
  const { fieldUids, subjectKeys, values } = raw.userFieldValues;
  let unreadable = 0;
  for (let i = 0; i < fieldUids.length; i++) {
    const field = fields.get(fieldUids[i]);
    // Values of fields the model leaves out, and of things that are not in the file, are expected.
    if (field === undefined) continue;
    const subjectUid = ids.of(field.subject, subjectKeys[i]);
    if (!subjects[field.subject].has(subjectUid)) continue;
    const value = userFieldValue(field, values[i]);
    if (value === undefined) unreadable++;
    else field.values.set(subjectUid, value);
  }
  issues.add('unreadable-values', 'UDFVALUE', unreadable);
  return [...fields.values()];
}

/** The value in the shape its field's type promises; undefined when the row holds another kind of value. */
function userFieldValue(field: UserField, value: UserFieldValue): UserFieldValue | undefined {
  switch (field.type) {
    case 'text':
      return typeof value === 'string' ? value : undefined;
    case 'indicator':
      return typeof value === 'string' ? USER_FIELD_INDICATORS.get(value.toLowerCase()) : undefined;
    case 'date':
      return value instanceof Date ? value : undefined;
    case 'number':
    case 'integer':
    case 'cost':
      return typeof value === 'number' ? value : undefined;
  }
}

function placeNotes(
  raw: RawTables,
  projects: ReadonlyMap<number, Project>,
  activities: ReadonlyMap<number, Activity>,
  wbs: ReadonlyMap<number, WbsNode>,
): void {
  for (const { note, topicUid } of raw.notes) {
    const subject = note.subject === 'activity' ? activities.get(note.subjectUid) : wbs.get(note.subjectUid);
    const project = subject === undefined ? undefined : projects.get(subject.projectUid);
    if (project === undefined) continue;
    note.topic = (topicUid === null ? undefined : raw.noteTopics.get(topicUid)) ?? '';
    project.notes.push(note);
  }
}

import type { TableHandler } from '../parse/table-scanner';
import type { Ids } from './ids';
import type { Issues } from './issues';
import { readActivityRows } from './read-activities';
import {
  readActivityCodeRows,
  readActivityCodeValueRows,
  readCodeAssignmentRows,
  type ActivityCodeRow,
  type ActivityCodeValueRow,
  type CodeAssignmentRows,
} from './read-activity-codes';
import { readCalendarRows } from './read-calendars';
import { readActivityNoteRows, readNoteTopicRows, readWbsNoteRows, type NoteRow } from './read-notes';
import { readProjectRows, readScheduleOptionRows, type ProjectRow } from './read-projects';
import { readRelationshipRows, type RelationshipRow } from './read-relationships';
import {
  readAssignmentRows,
  readResourceRows,
  readRoleRows,
  readUnitRows,
  type AssignmentRow,
  type ResourceRow,
} from './read-resources';
import { readUserFieldRows, readUserFieldValueRows, type UserFieldValueRows } from './read-user-fields';
import { readWbsRows, type WbsRow } from './read-wbs';
import type { Activity, Calendar, Role, ScheduleOptions, UserField } from './types';

/**
 * The rows of the tables the model is built from, read but not yet tied together: a file may
 * list its tables in any order, so nothing is looked up until all of them are in.
 */
export interface RawTables {
  projects: ProjectRow[];
  scheduleOptions: Map<number, ScheduleOptions>;
  wbs: WbsRow[];
  activities: Activity[];
  relationships: RelationshipRow[];
  calendars: Calendar[];
  resources: ResourceRow[];
  units: Map<number, string>;
  roles: Role[];
  assignments: AssignmentRow[];
  activityCodes: ActivityCodeRow[];
  activityCodeValues: ActivityCodeValueRow[];
  codeAssignments: CodeAssignmentRows;
  userFields: UserField[];
  userFieldValues: UserFieldValueRows;
  noteTopics: Map<number, string>;
  notes: NoteRow[];
}

export function createRawTables(): RawTables {
  return {
    projects: [],
    scheduleOptions: new Map(),
    wbs: [],
    activities: [],
    relationships: [],
    calendars: [],
    resources: [],
    units: new Map(),
    roles: [],
    assignments: [],
    activityCodes: [],
    activityCodeValues: [],
    codeAssignments: { activityUids: [], valueUids: [] },
    userFields: [],
    userFieldValues: { fieldUids: [], subjectKeys: [], values: [] },
    noteTopics: new Map(),
    notes: [],
  };
}

/** The tables this reader understands, by name, each with the function that collects its rows into `raw`. */
export function tableHandlers(raw: RawTables, ids: Ids, issues: Issues): Map<string, TableHandler> {
  return new Map<string, TableHandler>([
    ['PROJECT', (rows) => readProjectRows(rows, raw.projects, ids, issues)],
    ['SCHEDOPTIONS', (rows) => readScheduleOptionRows(rows, raw.scheduleOptions, ids)],
    ['PROJWBS', (rows) => readWbsRows(rows, raw.wbs, ids, issues)],
    ['TASK', (rows) => readActivityRows(rows, raw.activities, ids, issues)],
    ['TASKPRED', (rows) => readRelationshipRows(rows, raw.relationships, ids, issues)],
    ['CALENDAR', (rows) => readCalendarRows(rows, raw.calendars, ids, issues)],
    ['RSRC', (rows) => readResourceRows(rows, raw.resources, ids, issues)],
    ['UMEASURE', (rows) => readUnitRows(rows, raw.units, ids)],
    ['ROLES', (rows) => readRoleRows(rows, raw.roles, ids, issues)],
    ['TASKRSRC', (rows) => readAssignmentRows(rows, raw.assignments, ids, issues)],
    ['ACTVTYPE', (rows) => readActivityCodeRows(rows, raw.activityCodes, ids, issues)],
    ['ACTVCODE', (rows) => readActivityCodeValueRows(rows, raw.activityCodeValues, ids, issues)],
    ['TASKACTV', (rows) => readCodeAssignmentRows(rows, raw.codeAssignments, ids, issues)],
    ['UDFTYPE', (rows) => readUserFieldRows(rows, raw.userFields, ids, issues)],
    ['UDFVALUE', (rows) => readUserFieldValueRows(rows, raw.userFieldValues, ids, issues)],
    ['MEMOTYPE', (rows) => readNoteTopicRows(rows, raw.noteTopics, ids)],
    ['TASKMEMO', (rows) => readActivityNoteRows(rows, raw.notes, ids)],
    ['WBSMEMO', (rows) => readWbsNoteRows(rows, raw.notes, ids)],
  ]);
}

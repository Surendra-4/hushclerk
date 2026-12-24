/**
 * Compares this reader with the Python `xerparser` package over the corpus, value by value.
 *
 * Run on the server, from the project folder, after oracle-dump.py:
 *
 *     npx tsx packages/xer/scripts/cross-check.ts packages/xer/corpus packages/xer/.tmp/oracle
 *
 * It checks the row count of every table, then every project, WBS node, activity, relationship,
 * calendar and assignment the oracle's tokenizer saw against the model, and where the oracle's
 * own model loads, its start, finish, critical flag and percent complete per activity. A
 * difference with a known cause is counted under that cause; anything else is listed as
 * unexplained and makes the script exit with 1.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { XerError, indexXerFile, readXer } from '../src/index';
import type { Activity, Project, XerFile } from '../src/index';

interface OracleActivity {
  start: string | { error: string } | null;
  finish: string | { error: string } | null;
  is_critical: boolean;
  is_longest_path: boolean;
  percent_complete: number | { error: string };
}

interface OracleDump {
  file: string;
  read_error: string | null;
  model_error: string | null;
  counts: Record<string, number> | null;
  fields: Record<string, string[]>;
  tables: Record<string, (string | null)[][]> | null;
  model: { projects: string[]; activities: Record<string, OracleActivity>; relationships: number } | null;
}

const STATUSES: Record<string, string> = { TK_NotStart: 'notStarted', TK_Active: 'inProgress', TK_Complete: 'completed' };
const TYPES: Record<string, string> = {
  TT_Task: 'task',
  TT_Rsrc: 'resourceDependent',
  TT_LOE: 'levelOfEffort',
  TT_Mile: 'startMilestone',
  TT_FinMile: 'finishMilestone',
  TT_WBS: 'wbsSummary',
};
const PERCENT_TYPES: Record<string, string> = { CP_Drtn: 'duration', CP_Phys: 'physical', CP_Units: 'units' };
const CONSTRAINTS: Record<string, string> = {
  CS_MSO: 'startOn',
  CS_MSOB: 'startOnOrBefore',
  CS_MSOA: 'startOnOrAfter',
  CS_MEO: 'finishOn',
  CS_MEOB: 'finishOnOrBefore',
  CS_MEOA: 'finishOnOrAfter',
  CS_MANDSTART: 'mandatoryStart',
  CS_MANDFIN: 'mandatoryFinish',
  CS_ALAP: 'asLateAsPossible',
};
const LINKS: Record<string, string> = { PR_FS: 'FS', PR_SS: 'SS', PR_FF: 'FF', PR_SF: 'SF' };

const tally = new Map<string, number>();
const examples = new Map<string, string[]>();

function count(key: string, example?: string): void {
  tally.set(key, (tally.get(key) ?? 0) + 1);
  if (example !== undefined) {
    const list = examples.get(key) ?? [];
    if (list.length < 6) list.push(example);
    examples.set(key, list);
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function stamp(date: Date | null): string | null {
  if (date === null) return null;
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/** The oracle's text as this reader should have read it: P6's doubled quotes undone. */
function oracleText(value: string | null): string {
  return (value ?? '').replaceAll('""', '"');
}

/** Python's cp1252 codec drops the five bytes the code page leaves undefined; browsers map them to C1 controls. */
function withoutUndefinedBytes(value: string): string {
  return value.replace(/[\u0081\u008d\u008f\u0090\u009d]/g, '');
}

function oracleNumber(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const parsed = Number(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function isWholeNumber(value: string | null): value is string {
  return value !== null && /^\d+$/.test(value);
}

interface Row {
  get(name: string): string | null;
}

function rowsOf(dump: OracleDump, table: string): Row[] {
  const names = dump.fields[table];
  return (dump.tables?.[table] ?? []).map((values) => ({ get: (name) => values[names.indexOf(name)] ?? null }));
}

/** Compares one value and counts the outcome under `what`. */
function check(what: string, where: string, oracle: unknown, mine: unknown): void {
  count('values compared');
  if (oracle === mine) return;
  count(`UNEXPLAINED ${what}`, `${where}: oracle ${JSON.stringify(oracle)} / mine ${JSON.stringify(mine)}`);
}

function checkDate(what: string, where: string, oracle: string | null, mine: Date | null): void {
  const text = (oracle ?? '').trim();
  if (text !== '' && !/^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$/.test(text)) {
    if (mine === null) count('explained: value is not a date in P6\'s format, read as empty');
    else count(`UNEXPLAINED ${what}`, `${where}: oracle ${JSON.stringify(oracle)} / mine ${stamp(mine)}`);
    return;
  }
  const expected = text === '' ? null : text.length === 10 ? `${text} 00:00` : text.slice(0, 16).replace('T', ' ');
  check(what, where, expected, stamp(mine));
}

/** Counts a row the oracle has and the model does not, under its cause when that is known. */
function missing(file: XerFile, table: string, what: string, where: string, ownerInFile: boolean): void {
  if (!file.tables.some((mine) => mine.name === table)) {
    count('explained: row of a table after the %E end marker, which this reader stops at');
  } else if (file.warnings.some((warning) => warning.code === 'truncated') && file.tables.at(-1)?.name === table) {
    count('explained: cut-off last row of a file without its end marker, dropped');
  } else if (!ownerInFile) {
    count(`explained: ${what} of something that is not in the file, left out`);
  } else {
    count(`UNEXPLAINED ${what} missing`, where);
  }
}

function compareActivities(dump: OracleDump, file: XerFile, activities: ReadonlyMap<number, Activity>): void {
  const projects = new Map<number, Project>();
  for (const project of [...file.projects, ...file.externalProjects]) projects.set(project.uid, project);
  const seen = new Set<string>();

  for (const row of rowsOf(dump, 'TASK')) {
    const id = row.get('task_id');
    const projectId = row.get('proj_id');
    if (!isWholeNumber(id) || !isWholeNumber(projectId)) {
      count('activities skipped: keys are not whole numbers');
      continue;
    }
    const where = `${dump.file} task ${id}`;
    const mine = activities.get(Number(id));
    if (seen.has(id)) {
      count('explained: activity repeats the id of an earlier row, first one kept');
      continue;
    }
    seen.add(id);
    if (mine === undefined) {
      missing(file, 'TASK', 'activity', where, projects.has(Number(projectId)));
      continue;
    }
    if (/[\r\n]/.test(mine.name)) {
      count('explained: value with a line break in it, where the oracle\'s line-based tokenizer cuts the row');
      continue;
    }
    count('activities compared');
    check('task proj_id', where, Number(projectId), mine.projectUid);
    check('task_code', where, withoutUndefinedBytes(oracleText(row.get('task_code'))), withoutUndefinedBytes(mine.activityId));
    check('task_name', where, withoutUndefinedBytes(oracleText(row.get('task_name'))), withoutUndefinedBytes(mine.name));

    const status = row.get('status_code');
    if (status !== null && status in STATUSES) check('status_code', where, STATUSES[status], mine.status);
    else count('explained: status code missing or not one of P6\'s, inferred from actual dates');
    const type = row.get('task_type');
    if (type !== null && type in TYPES) check('task_type', where, TYPES[type], mine.type);
    else count('explained: activity type missing or not one of P6\'s, read as a task');
    const percentType = row.get('complete_pct_type');
    if (percentType !== null && percentType in PERCENT_TYPES) check('complete_pct_type', where, PERCENT_TYPES[percentType], mine.percentCompleteType);

    const wbs = row.get('wbs_id');
    if (isWholeNumber(wbs) && mine.wbsUid !== null) check('wbs_id', where, Number(wbs), mine.wbsUid);
    const calendar = row.get('clndr_id');
    if (isWholeNumber(calendar) && mine.calendarUid !== null) check('clndr_id', where, Number(calendar), mine.calendarUid);

    checkDate('target_start_date', where, row.get('target_start_date'), mine.plannedStart);
    checkDate('target_end_date', where, row.get('target_end_date'), mine.plannedFinish);
    checkDate('act_start_date', where, row.get('act_start_date'), mine.actualStart);
    checkDate('act_end_date', where, row.get('act_end_date'), mine.actualFinish);
    checkDate('early_start_date', where, row.get('early_start_date'), mine.earlyStart);
    checkDate('early_end_date', where, row.get('early_end_date'), mine.earlyFinish);
    checkDate('late_start_date', where, row.get('late_start_date'), mine.lateStart);
    checkDate('late_end_date', where, row.get('late_end_date'), mine.lateFinish);
    checkDate('restart_date', where, row.get('restart_date'), mine.remainingEarlyStart);
    checkDate('reend_date', where, row.get('reend_date'), mine.remainingEarlyFinish);
    checkDate('rem_late_start_date', where, row.get('rem_late_start_date'), mine.remainingLateStart);
    checkDate('rem_late_end_date', where, row.get('rem_late_end_date'), mine.remainingLateFinish);
    checkDate('expect_end_date', where, row.get('expect_end_date'), mine.expectedFinish);
    checkDate('suspend_date', where, row.get('suspend_date'), mine.suspendDate);
    checkDate('resume_date', where, row.get('resume_date'), mine.resumeDate);
    checkDate('external_early_start_date', where, row.get('external_early_start_date'), mine.externalEarlyStart);
    checkDate('external_late_end_date', where, row.get('external_late_end_date'), mine.externalLateFinish);

    for (const [typeField, dateField, constraint] of [
      ['cstr_type', 'cstr_date', mine.primaryConstraint],
      ['cstr_type2', 'cstr_date2', mine.secondaryConstraint],
    ] as const) {
      const written = row.get(typeField) ?? '';
      if (written === '') check(typeField, where, null, constraint);
      else if (written in CONSTRAINTS) {
        check(typeField, where, CONSTRAINTS[written], constraint?.type ?? null);
        checkDate(dateField, where, row.get(dateField), constraint?.date ?? null);
      } else count('explained: constraint code is not one of P6\'s, read as no constraint');
    }

    check('target_drtn_hr_cnt', where, oracleNumber(row.get('target_drtn_hr_cnt')) ?? 0, mine.originalDurationHours);
    check('remain_drtn_hr_cnt', where, oracleNumber(row.get('remain_drtn_hr_cnt')) ?? 0, mine.remainingDurationHours);
    check('total_float_hr_cnt', where, oracleNumber(row.get('total_float_hr_cnt')), mine.totalFloatHours);
    check('free_float_hr_cnt', where, oracleNumber(row.get('free_float_hr_cnt')), mine.freeFloatHours);
    check('driving_path_flag', where, row.get('driving_path_flag') === 'Y', mine.longestPath);
    check('float_path', where, oracleNumber(row.get('float_path')), mine.floatPath);
    check('float_path_order', where, oracleNumber(row.get('float_path_order')), mine.floatPathOrder);
    check('target_work_qty', where, oracleNumber(row.get('target_work_qty')) ?? 0, mine.budgetedLaborUnits);
    check('act_work_qty', where, oracleNumber(row.get('act_work_qty')) ?? 0, mine.actualLaborUnits);
    check('remain_work_qty', where, oracleNumber(row.get('remain_work_qty')) ?? 0, mine.remainingLaborUnits);
    check('target_equip_qty', where, oracleNumber(row.get('target_equip_qty')) ?? 0, mine.budgetedNonlaborUnits);
    check('act_equip_qty', where, oracleNumber(row.get('act_equip_qty')) ?? 0, mine.actualNonlaborUnits);
    check('remain_equip_qty', where, oracleNumber(row.get('remain_equip_qty')) ?? 0, mine.remainingNonlaborUnits);

    const derived = dump.model?.activities[id];
    if (derived !== undefined) compareDerived(where, derived, mine, projects.get(mine.projectUid));
  }
}

/** The oracle's own derived values. Its rules are simpler than P6's, so each known difference has a name. */
function compareDerived(where: string, oracle: OracleActivity, mine: Activity, project: Project | undefined): void {
  count('activities compared with the oracle\'s derived values');

  // Oracle: actual start, else early start.
  if (typeof oracle.start === 'string') {
    if (oracle.start === stamp(mine.start)) count('start agrees');
    else if (mine.actualStart === null && stamp(mine.start) === stamp(mine.remainingEarlyStart)) {
      count('explained: Start is the remaining early start, which differs from the early start the oracle uses');
    } else count('UNEXPLAINED start', `${where}: oracle ${oracle.start} / mine ${stamp(mine.start)}`);
  } else if (mine.actualStart === null && mine.earlyStart === null) {
    count('explained: no actual or early start, the oracle raises, this reader falls back');
  } else count('UNEXPLAINED start', `${where}: oracle raises / mine ${stamp(mine.start)}`);

  // Oracle: actual finish, else remaining early finish, else early finish.
  if (typeof oracle.finish === 'string') {
    if (oracle.finish === stamp(mine.finish)) count('finish agrees');
    else count('UNEXPLAINED finish', `${where}: oracle ${oracle.finish} / mine ${stamp(mine.finish)}`);
  } else if (mine.actualFinish === null && mine.remainingEarlyFinish === null && mine.earlyFinish === null) {
    count('explained: no actual, remaining or early finish, the oracle raises, this reader falls back');
  } else count('UNEXPLAINED finish', `${where}: oracle raises / mine ${stamp(mine.finish)}`);

  // Oracle: total float present and at or below zero, whatever the project says.
  if (oracle.is_critical === mine.critical) count('critical agrees');
  else if (project?.criticalDefinition.by === 'longestPath') {
    count('explained: project defines critical by longest path, the oracle always uses total float <= 0');
  } else if (project?.criticalDefinition.by === 'totalFloat' && project.criticalDefinition.thresholdHours !== 0) {
    count('explained: project\'s critical float threshold is not zero, the oracle always uses zero');
  } else if (mine.status === 'completed' && oracle.is_critical) {
    count('explained: completed activity that still carries a float value, never critical in P6');
  } else count('UNEXPLAINED critical', `${where}: oracle ${oracle.is_critical} / mine ${mine.critical} float ${mine.totalFloatHours}`);

  if (typeof oracle.percent_complete === 'number') {
    // For units the oracle takes one minus actual over budgeted units (zero without a budget),
    // where P6 takes actual over at-completion units; the difference counts as explained only
    // when the oracle's figure is what that formula gives.
    const budgeted = mine.budgetedLaborUnits + mine.budgetedNonlaborUnits;
    const actual = mine.actualLaborUnits + mine.actualNonlaborUnits;
    const oracleUnits = budgeted === 0 ? 0 : 1 - actual / budgeted;
    if (Math.abs(oracle.percent_complete * 100 - mine.percentComplete) < 0.006) count('percent complete agrees');
    else if (mine.percentCompleteType === 'units' && Math.abs(oracle.percent_complete - oracleUnits) < 0.00006) {
      count('explained: units percent complete, where the oracle computes 1 - actual/budgeted units');
    } else {
      count('UNEXPLAINED percent complete', `${where}: oracle ${oracle.percent_complete} / mine ${mine.percentComplete} (${mine.status})`);
    }
  }
}

function compareOthers(dump: OracleDump, file: XerFile): void {
  const index = indexXerFile(file);

  for (const row of rowsOf(dump, 'PROJECT')) {
    const id = row.get('proj_id');
    if (!isWholeNumber(id)) continue;
    const where = `${dump.file} project ${id}`;
    const mine = index.projects.get(Number(id));
    if (mine === undefined) {
      missing(file, 'PROJECT', 'project', where, true);
      continue;
    }
    count('projects compared');
    check('proj_short_name', where, withoutUndefinedBytes(oracleText(row.get('proj_short_name'))), withoutUndefinedBytes(mine.projectId));
    checkDate('last_recalc_date', where, row.get('last_recalc_date'), mine.dataDate);
    checkDate('plan_start_date', where, row.get('plan_start_date'), mine.plannedStart);
    checkDate('plan_end_date', where, row.get('plan_end_date'), mine.mustFinishBy);
    checkDate('scd_end_date', where, row.get('scd_end_date'), mine.scheduledFinish);
    const definition = mine.criticalDefinition;
    check('critical_path_type', where, row.get('critical_path_type') === 'CT_DrivPath' ? 'longestPath' : 'totalFloat', definition.by);
    if (definition.by === 'totalFloat') check('critical_drtn_hr_cnt', where, oracleNumber(row.get('critical_drtn_hr_cnt')) ?? 0, definition.thresholdHours);
  }

  const seenNodes = new Set<string>();
  for (const row of rowsOf(dump, 'PROJWBS')) {
    const id = row.get('wbs_id');
    if (!isWholeNumber(id) || seenNodes.has(id)) continue;
    seenNodes.add(id);
    const where = `${dump.file} wbs ${id}`;
    const mine = index.wbs.get(Number(id));
    if (mine === undefined) {
      const project = row.get('proj_id');
      missing(file, 'PROJWBS', 'WBS node', where, isWholeNumber(project) && index.projects.has(Number(project)));
      continue;
    }
    count('wbs nodes compared');
    check('wbs_name', where, withoutUndefinedBytes(oracleText(row.get('wbs_name'))), withoutUndefinedBytes(mine.name));
    check('wbs_short_name', where, withoutUndefinedBytes(oracleText(row.get('wbs_short_name'))), withoutUndefinedBytes(mine.shortCode));
    const parent = row.get('parent_wbs_id');
    const parentInFile = isWholeNumber(parent) && index.wbs.get(Number(parent))?.projectUid === mine.projectUid;
    check('parent_wbs_id', where, parentInFile && row.get('proj_node_flag') !== 'Y' ? Number(parent) : null, mine.parentUid);
  }

  const relationships = new Map<number, { predecessorUid: number; successorUid: number; type: string; lagHours: number }>();
  for (const project of index.projects.values()) {
    for (const relationship of project.relationships) relationships.set(relationship.uid, relationship);
  }
  const seenLinks = new Set<string>();
  for (const row of rowsOf(dump, 'TASKPRED')) {
    const id = row.get('task_pred_id');
    const successor = row.get('task_id');
    const predecessor = row.get('pred_task_id');
    if (!isWholeNumber(id) || !isWholeNumber(successor) || !isWholeNumber(predecessor) || seenLinks.has(id)) continue;
    seenLinks.add(id);
    const where = `${dump.file} relationship ${id}`;
    const mine = relationships.get(Number(id));
    if (mine === undefined) {
      const bothEnds = index.activities.has(Number(successor)) && index.activities.has(Number(predecessor));
      missing(file, 'TASKPRED', 'relationship', where, bothEnds);
      continue;
    }
    count('relationships compared');
    check('pred task_id', where, Number(successor), mine.successorUid);
    check('pred_task_id', where, Number(predecessor), mine.predecessorUid);
    const link = row.get('pred_type');
    if (link !== null && link in LINKS) check('pred_type', where, LINKS[link], mine.type);
    const lag = oracleNumber(row.get('lag_hr_cnt'));
    if (lag !== null || (row.get('lag_hr_cnt') ?? '') === '') check('lag_hr_cnt', where, lag ?? 0, mine.lagHours);
    else count('explained: lag is not a number, read as zero');
  }

  for (const row of rowsOf(dump, 'CALENDAR')) {
    const id = row.get('clndr_id');
    if (!isWholeNumber(id)) continue;
    const mine = index.calendars.get(Number(id));
    const where = `${dump.file} calendar ${id}`;
    if (mine === undefined) {
      missing(file, 'CALENDAR', 'calendar', where, true);
      continue;
    }
    count('calendars compared');
    check('clndr_name', where, withoutUndefinedBytes(oracleText(row.get('clndr_name'))), withoutUndefinedBytes(mine.name));
    const hours = oracleNumber(row.get('day_hr_cnt'));
    if (hours !== null && hours > 0) check('day_hr_cnt', where, hours, mine.hoursPerDay);
  }

  const assignments = new Map<number, { budgetedUnits: number; remainingUnits: number; actualUnits: number; budgetedCost: number; remainingCost: number; actualCost: number }>();
  for (const project of index.projects.values()) {
    for (const assignment of project.assignments) assignments.set(assignment.uid, assignment);
  }
  const seenAssignments = new Set<string>();
  for (const row of rowsOf(dump, 'TASKRSRC')) {
    const id = row.get('taskrsrc_id');
    if (!isWholeNumber(id) || seenAssignments.has(id)) continue;
    seenAssignments.add(id);
    const mine = assignments.get(Number(id));
    const where = `${dump.file} assignment ${id}`;
    if (mine === undefined) {
      const activity = row.get('task_id');
      missing(file, 'TASKRSRC', 'assignment', where, isWholeNumber(activity) && index.activities.has(Number(activity)));
      continue;
    }
    count('assignments compared');
    const sum = (a: string, b: string): number => (oracleNumber(row.get(a)) ?? 0) + (oracleNumber(row.get(b)) ?? 0);
    check('target_qty', where, oracleNumber(row.get('target_qty')) ?? 0, mine.budgetedUnits);
    check('remain_qty', where, oracleNumber(row.get('remain_qty')) ?? 0, mine.remainingUnits);
    check('act_reg_qty + act_ot_qty', where, sum('act_reg_qty', 'act_ot_qty'), mine.actualUnits);
    check('target_cost', where, oracleNumber(row.get('target_cost')) ?? 0, mine.budgetedCost);
    check('remain_cost', where, oracleNumber(row.get('remain_cost')) ?? 0, mine.remainingCost);
    check('act_reg_cost + act_ot_cost', where, sum('act_reg_cost', 'act_ot_cost'), mine.actualCost);
  }
}

interface SecondOracleDump {
  error: string | null;
  activities: Record<string, { duration_days?: number | null; total_float_days?: number | null }> | null;
}

/** PyP6XER's durations and float in days of the activity's calendar, the conversion xerparser does not make. */
function compareDays(second: SecondOracleDump, dump: OracleDump, activities: ReadonlyMap<number, Activity>): void {
  const calendarsThatSayHours = new Set<number>();
  for (const row of rowsOf(dump, 'CALENDAR')) {
    const id = row.get('clndr_id');
    if (isWholeNumber(id) && (oracleNumber(row.get('day_hr_cnt')) ?? 0) > 0) calendarsThatSayHours.add(Number(id));
  }
  const differentDivisor =
    'explained: activity without a calendar, or whose calendar does not say how long a day is: the second oracle divides by 8, this reader by the project calendar\'s day or the length of the working days';

  for (const [id, oracle] of Object.entries(second.activities ?? {})) {
    const mine = isWholeNumber(id) ? activities.get(Number(id)) : undefined;
    if (mine === undefined || oracle.duration_days === undefined || /[\r\n]/.test(mine.name)) continue;
    count('activities compared with the second oracle\'s days');
    const where = `${dump.file} task ${id}`;
    const sameDivisor = mine.calendarUid !== null && calendarsThatSayHours.has(mine.calendarUid);
    const agree = (theirs: number, ours: number): boolean => Math.abs(theirs - ours) < 1e-9;

    if (agree(oracle.duration_days ?? 0, mine.originalDurationDays)) count('original duration in days agrees');
    else if (!sameDivisor) count(differentDivisor);
    else count('UNEXPLAINED original duration in days', `${where}: oracle ${oracle.duration_days} / mine ${mine.originalDurationDays}`);

    // The second oracle gives no float in days for a float of zero.
    if (oracle.total_float_days === null || oracle.total_float_days === undefined) {
      if (mine.totalFloatDays === null || mine.totalFloatDays === 0) count('total float in days agrees');
      else count('UNEXPLAINED total float in days', `${where}: oracle none / mine ${mine.totalFloatDays}`);
    } else if (mine.totalFloatDays !== null && agree(oracle.total_float_days, mine.totalFloatDays)) {
      count('total float in days agrees');
    } else if (!sameDivisor) {
      count(differentDivisor);
    } else {
      count('UNEXPLAINED total float in days', `${where}: oracle ${oracle.total_float_days} / mine ${mine.totalFloatDays}`);
    }
  }
}

function compareCounts(dump: OracleDump, file: XerFile): void {
  const mine = new Map<string, number>();
  for (const table of file.tables) mine.set(table.name, (mine.get(table.name) ?? 0) + table.rowCount);
  for (const [name, rows] of Object.entries(dump.counts ?? {})) {
    count('table row counts compared');
    const counted = mine.get(name) ?? mine.get(name.trim());
    if (counted === rows) continue;
    if (file.warnings.some((warning) => warning.code === 'truncated')) {
      count('explained: row count of a file without its end marker, whose cut-off last row is dropped');
    } else if (counted === undefined) {
      count('explained: table after the %E end marker, which this reader stops at');
    } else {
      count('UNEXPLAINED row count', `${dump.file} ${name}: oracle ${rows} / mine ${counted}`);
    }
  }
}

const [corpus, oracleFolder] = process.argv.slice(2);
if (corpus === undefined || oracleFolder === undefined) {
  process.stderr.write('usage: cross-check.ts <corpus folder> <oracle dump folder>\n');
  process.exit(2);
}

const SECOND_ORACLE = '.pyp6xer.json';

for (const name of readdirSync(oracleFolder).sort()) {
  if (!name.endsWith('.json') || name.endsWith(SECOND_ORACLE)) continue;
  const dump = JSON.parse(readFileSync(join(oracleFolder, name), 'utf8')) as OracleDump;
  let file: XerFile | undefined;
  let failure = '';
  try {
    // The oracle always decodes as Windows-1252, so for the comparison this reader does too.
    file = readXer(new Uint8Array(readFileSync(join(corpus, dump.file))), { encoding: 'windows-1252', allowTruncated: true });
  } catch (error) {
    failure = error instanceof XerError ? error.code : `crash: ${String(error)}`;
  }

  count('files');
  if (dump.read_error !== null) {
    if (file === undefined) count(`both reject (${failure})`);
    else count('UNEXPLAINED only this reader reads', dump.file);
    continue;
  }
  if (file === undefined) {
    if (failure === 'no-project' && (dump.counts?.PROJECT ?? 0) === 0) count('explained: no PROJECT rows, this reader refuses the file, the oracle\'s tokenizer has no such rule');
    else count('UNEXPLAINED only the oracle reads', `${dump.file}: ${failure}`);
    continue;
  }
  count('files read by both');
  if (dump.model === null) count('files where the oracle\'s own model does not load (tokenizer layer compared only)');
  const { activities } = indexXerFile(file);
  compareCounts(dump, file);
  compareActivities(dump, file, activities);
  compareOthers(dump, file);
  const second = join(oracleFolder, name.replace(/\.json$/, SECOND_ORACLE));
  if (existsSync(second)) compareDays(JSON.parse(readFileSync(second, 'utf8')) as SecondOracleDump, dump, activities);
}

const unexplained = [...tally].filter(([key]) => key.startsWith('UNEXPLAINED'));
const lines = [...tally].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${String(value).padStart(9)}  ${key}`);
process.stdout.write(`${lines.join('\n')}\n`);
for (const [key] of unexplained) {
  process.stdout.write(`\n${key}\n`);
  for (const example of examples.get(key) ?? []) process.stdout.write(`    ${example}\n`);
}
process.exit(unexplained.length === 0 ? 0 : 1);

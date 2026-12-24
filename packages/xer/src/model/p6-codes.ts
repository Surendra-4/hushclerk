import type { RowReader } from '../parse/table-scanner';
import type {
  ActivityStatus,
  ActivityType,
  CalendarType,
  ConstraintType,
  LagCalendar,
  PercentCompleteType,
  RelationshipType,
  ResourceType,
  ScheduleOptions,
  UserFieldSubject,
  UserFieldType,
} from './types';

// Each map below gives, for one enumerated field, the codes P6 writes (in lower case) and what
// the model calls them.

export const ACTIVITY_TYPES = new Map<string, ActivityType>([
  ['tt_task', 'task'],
  ['tt_rsrc', 'resourceDependent'],
  ['tt_loe', 'levelOfEffort'],
  ['tt_mile', 'startMilestone'],
  ['tt_finmile', 'finishMilestone'],
  ['tt_wbs', 'wbsSummary'],
]);

export const ACTIVITY_STATUSES = new Map<string, ActivityStatus>([
  ['tk_notstart', 'notStarted'],
  ['tk_active', 'inProgress'],
  ['tk_complete', 'completed'],
]);

export const PERCENT_COMPLETE_TYPES = new Map<string, PercentCompleteType>([
  ['cp_drtn', 'duration'],
  ['cp_phys', 'physical'],
  ['cp_units', 'units'],
]);

export const CONSTRAINT_TYPES = new Map<string, ConstraintType>([
  ['cs_mso', 'startOn'],
  ['cs_msob', 'startOnOrBefore'],
  ['cs_msoa', 'startOnOrAfter'],
  ['cs_meo', 'finishOn'],
  ['cs_meob', 'finishOnOrBefore'],
  ['cs_meoa', 'finishOnOrAfter'],
  ['cs_mandstart', 'mandatoryStart'],
  ['cs_mandfin', 'mandatoryFinish'],
  ['cs_alap', 'asLateAsPossible'],
]);

/** Files written by other tools sometimes drop the PR_ prefix. */
export const RELATIONSHIP_TYPES = new Map<string, RelationshipType>([
  ['pr_fs', 'FS'],
  ['pr_ss', 'SS'],
  ['pr_ff', 'FF'],
  ['pr_sf', 'SF'],
  ['fs', 'FS'],
  ['ss', 'SS'],
  ['ff', 'FF'],
  ['sf', 'SF'],
]);

export const CALENDAR_TYPES = new Map<string, CalendarType>([
  ['ca_base', 'global'],
  ['ca_project', 'project'],
  ['ca_rsrc', 'resource'],
]);

export const RESOURCE_TYPES = new Map<string, ResourceType>([
  ['rt_labor', 'labor'],
  ['rt_equip', 'nonlabor'],
  ['rt_mat', 'material'],
]);

export const LAG_CALENDARS = new Map<string, LagCalendar>([
  ['rcal_predecessor', 'predecessor'],
  ['rcal_successor', 'successor'],
  ['rcal_24hour', 'twentyFourHour'],
  ['rcal_projdefault', 'projectDefault'],
]);

export const TOTAL_FLOAT_SOURCES = new Map<string, ScheduleOptions['totalFloatFrom']>([
  ['ft_ss', 'start'],
  ['ft_ff', 'finish'],
  ['ft_min', 'smallest'],
]);

export const ACTIVITY_CODE_SCOPES = new Map<string, 'global' | 'eps' | 'project'>([
  ['as_global', 'global'],
  ['as_eps', 'eps'],
  ['as_project', 'project'],
]);

/** The tables a user-defined field can belong to that the model carries. */
export const USER_FIELD_SUBJECTS = new Map<string, UserFieldSubject>([
  ['project', 'project'],
  ['projwbs', 'wbs'],
  ['task', 'activity'],
  ['rsrc', 'resource'],
  ['taskrsrc', 'assignment'],
]);

export const USER_FIELD_TYPES = new Map<string, UserFieldType>([
  ['ft_text', 'text'],
  ['ft_start_date', 'date'],
  ['ft_end_date', 'date'],
  ['ft_float', 'number'],
  ['ft_float_2_decimals', 'number'],
  ['ft_int', 'integer'],
  ['ft_money', 'cost'],
  ['ft_statictype', 'indicator'],
]);

/**
 * The four marks of an indicator field. P6's documentation lists them in this order (red,
 * yellow, green, blue) but does not give the stored codes; the pairing follows that order.
 */
export const USER_FIELD_INDICATORS = new Map<string, string>([
  ['udf_g1', 'red'],
  ['udf_g2', 'yellow'],
  ['udf_g3', 'green'],
  ['udf_g4', 'blue'],
]);

/**
 * Reads an enumerated field. An empty value gives the fallback silently; a value this reader
 * does not know gives the fallback too and is counted among the unreadable values.
 */
export function readCode<T, F>(rows: RowReader, column: number, codes: ReadonlyMap<string, T>, fallback: F): T | F {
  const written = rows.text(column);
  if (written === '') return fallback;
  const value = codes.get(written.toLowerCase());
  if (value !== undefined) return value;
  rows.reportUnreadable();
  return fallback;
}

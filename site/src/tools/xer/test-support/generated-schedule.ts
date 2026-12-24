/**
 * A schedule of any size, made up for the tests that need a big one: 20 areas of 10 work
 * packages each, with the activities spread evenly over the packages in five chains per package.
 * The same count always gives the same file. Only the tests use this.
 */
import { tableOf, xerDate, xerText } from './xer-text';

const PROJECT = 1;
const CALENDAR = 10;
const ROOT = 100;
const AREAS = 20;
const PACKAGES_PER_AREA = 10;
const CHAINS = 5;
/** Working days from the start of one activity of a chain to the start of the next. */
const PITCH = 8;
const HOURS_PER_DAY = 8;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/** Monday 5 January 2026. */
const FIRST_DAY = Date.UTC(2026, 0, 5);
/** The working day on which the data date falls: about fourteen months in. */
const DATA_DAY = 300;

const FIVE_DAY_WEEK =
  '(0||CalendarData()((0||DaysOfWeek()((0||1()())' +
  [2, 3, 4, 5, 6].map((day) => `(0||${day}()((0||0(s|08:00|f|16:00)())))`).join('') +
  '(0||7()())))))';

/** A row of a table, by field name. */
type Row = Record<string, string | number | null>;

/** Midnight of working day `n`, counting Mondays to Fridays from the first day. */
function workingDay(n: number): number {
  return FIRST_DAY + (Math.floor(n / 5) * 7 + (n % 5)) * MS_PER_DAY;
}

const startOf = (day: number): string => xerDate(workingDay(day) + 8 * MS_PER_HOUR);
const endOf = (day: number): string => xerDate(workingDay(day) + 16 * MS_PER_HOUR);

/** A number that looks arbitrary and is the same every time for the same `n`. */
function scatter(n: number): number {
  return ((n * 2654435761) >>> 0) % 1000;
}

/** The Activity ID of the `n`th activity, counting from 0: A000000, A000001 and so on. */
export function generatedActivityId(n: number): string {
  return `A${String(n).padStart(6, '0')}`;
}

/** How many WBS bands a generated schedule has: the project, its areas and their packages. */
export const GENERATED_BAND_COUNT = 1 + AREAS + AREAS * PACKAGES_PER_AREA;

/** The text of an XER file holding one project of `activityCount` activities. */
export function generatedXer(activityCount: number): string {
  const packages = AREAS * PACKAGES_PER_AREA;
  const wbs: Row[] = [
    { wbs_id: ROOT, proj_id: PROJECT, seq_num: 0, proj_node_flag: 'Y', wbs_short_name: 'BIG', wbs_name: 'Generated programme', parent_wbs_id: null },
  ];
  for (let area = 0; area < AREAS; area++) {
    const areaId = 1000 + area;
    wbs.push({ wbs_id: areaId, proj_id: PROJECT, seq_num: area, proj_node_flag: 'N', wbs_short_name: `A${area + 1}`, wbs_name: `Area ${area + 1}`, parent_wbs_id: ROOT });
    for (let pack = 0; pack < PACKAGES_PER_AREA; pack++) {
      wbs.push({
        wbs_id: 10_000 + area * PACKAGES_PER_AREA + pack,
        proj_id: PROJECT,
        seq_num: pack,
        proj_node_flag: 'N',
        wbs_short_name: `P${pack + 1}`,
        wbs_name: `Work package ${area + 1}.${pack + 1}`,
        parent_wbs_id: areaId,
      });
    }
  }

  const tasks: Row[] = [];
  const logic: Row[] = [];
  for (let n = 0; n < activityCount; n++) {
    const pack = n % packages;
    // The activity's place within its package: which chain, and how far along it.
    const place = Math.floor(n / packages);
    const start = (pack % 40) * 13 + (place % CHAINS) * 3 + Math.floor(place / CHAINS) * PITCH;
    const days = 3 + (scatter(n) % 9);
    const finish = start + days - 1;
    const status = finish < DATA_DAY ? 'TK_Complete' : start < DATA_DAY ? 'TK_Active' : 'TK_NotStart';
    const remaining = status === 'TK_Complete' ? 0 : status === 'TK_Active' ? finish - DATA_DAY + 1 : days;
    const float = status === 'TK_Complete' ? null : scatter(n + 7) % 7 === 0 ? 0 : (scatter(n + 13) % 40) * HOURS_PER_DAY;
    const early = status === 'TK_Complete' ? null : { start: startOf(Math.max(start, DATA_DAY)), finish: endOf(finish) };
    tasks.push({
      task_id: 100_000 + n,
      proj_id: PROJECT,
      wbs_id: 10_000 + pack,
      clndr_id: CALENDAR,
      task_code: generatedActivityId(n),
      task_name: `Activity ${n + 1} of work package ${Math.floor(pack / PACKAGES_PER_AREA) + 1}.${(pack % PACKAGES_PER_AREA) + 1}`,
      task_type: 'TT_Task',
      status_code: status,
      complete_pct_type: 'CP_Drtn',
      phys_complete_pct: 0,
      target_drtn_hr_cnt: days * HOURS_PER_DAY,
      remain_drtn_hr_cnt: remaining * HOURS_PER_DAY,
      total_float_hr_cnt: float,
      free_float_hr_cnt: float,
      target_start_date: startOf(start),
      target_end_date: endOf(finish),
      act_start_date: status === 'TK_NotStart' ? null : startOf(start),
      act_end_date: status === 'TK_Complete' ? endOf(finish) : null,
      early_start_date: early?.start ?? null,
      early_end_date: early?.finish ?? null,
      restart_date: early?.start ?? null,
      reend_date: early?.finish ?? null,
      driving_path_flag: float === 0 ? 'Y' : 'N',
    });
    // Each activity follows the one before it in its chain.
    const before = n - packages * CHAINS;
    if (before >= 0) {
      logic.push({
        task_pred_id: 1_000_000 + n,
        task_id: 100_000 + n,
        pred_task_id: 100_000 + before,
        proj_id: PROJECT,
        pred_proj_id: PROJECT,
        pred_type: 'PR_FS',
        lag_hr_cnt: 0,
      });
    }
  }

  return xerText([
    tableOf('PROJECT', [
      {
        proj_id: PROJECT,
        proj_short_name: 'BIG',
        clndr_id: CALENDAR,
        last_recalc_date: startOf(DATA_DAY),
        plan_start_date: startOf(0),
        critical_path_type: 'CT_TotFloat',
        critical_drtn_hr_cnt: 0,
        name_sep_char: '.',
        export_flag: 'Y',
      },
    ]),
    tableOf('CALENDAR', [
      {
        clndr_id: CALENDAR,
        default_flag: 'Y',
        clndr_name: 'Five-day week',
        clndr_type: 'CA_Base',
        day_hr_cnt: HOURS_PER_DAY,
        week_hr_cnt: 5 * HOURS_PER_DAY,
        clndr_data: FIVE_DAY_WEEK,
      },
    ]),
    tableOf('PROJWBS', wbs),
    tableOf('TASK', tasks),
    ...(logic.length === 0 ? [] : [tableOf('TASKPRED', logic)]),
  ]);
}

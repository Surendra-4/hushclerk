/**
 * The sample for the Schedule Viewer: a depot extension of 31 activities, with work done up to its
 * data date. The dates and the float are worked out here from the durations and the links, forwards
 * and then backwards, as P6 works them out, so that they agree with each other.
 */
import { tableOf, xerDate, xerText } from '../../src/tools/xer/test-support/xer-text';

const PROJECT = 1;
const CALENDAR = 10;
const HOURS_PER_DAY = 8;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Monday 3 August 2026. */
const FIRST_DAY = Date.UTC(2026, 7, 3);
/** Working days from the first day to the data date, which is Monday 2 November 2026. */
const DATA_DAY = 65;

/** Monday to Friday, 08:00 to 16:00. Day 1 is Sunday. */
const FIVE_DAY_WEEK =
  '(0||CalendarData()((0||DaysOfWeek()((0||1()())' +
  [2, 3, 4, 5, 6].map((day) => `(0||${day}()((0||0(s|08:00|f|16:00)())))`).join('') +
  '(0||7()())))))';

const WBS = [
  { id: 100, code: 'DEPOT', name: 'Depot extension', parent: null },
  { id: 110, code: 'DES', name: 'Design and approval', parent: 100 },
  { id: 120, code: 'ORD', name: 'Orders and deliveries', parent: 100 },
  { id: 130, code: 'CON', name: 'Construction', parent: 100 },
  { id: 131, code: 'GRD', name: 'Groundworks', parent: 130 },
  { id: 132, code: 'STR', name: 'Structure', parent: 130 },
  { id: 133, code: 'FIT', name: 'Services and finishes', parent: 130 },
  { id: 140, code: 'HND', name: 'Handover', parent: 100 },
] as const;

type Activity = readonly [id: string, name: string, wbs: number, days: number, after: readonly string[]];

/** In working days. Each starts when the last of those it comes after has finished. */
const ACTIVITIES: readonly Activity[] = [
  ['A1000', 'Notice to proceed', 110, 0, []],
  ['A1010', 'Survey the site', 110, 5, ['A1000']],
  ['A1020', 'Prepare drawings', 110, 15, ['A1010']],
  ['A1030', 'Client review', 110, 5, ['A1020']],
  ['A1040', 'Building approval', 110, 15, ['A1030']],
  ['A1050', 'Issue drawings', 110, 3, ['A1040']],
  ['B2000', 'Order steel', 120, 5, ['A1030']],
  ['B2010', 'Steel delivery', 120, 35, ['B2000']],
  ['B2020', 'Order panels', 120, 5, ['A1030']],
  ['B2030', 'Panel delivery', 120, 40, ['B2020']],
  ['B2040', 'Order electrics', 120, 5, ['A1050']],
  ['B2050', 'Electrics delivery', 120, 30, ['B2040']],
  ['C3000', 'Set up site', 131, 4, ['A1050']],
  ['C3010', 'Foundations', 131, 8, ['C3000']],
  ['C3020', 'Drainage', 131, 6, ['C3010']],
  ['C3030', 'Pour footings', 131, 7, ['C3010']],
  ['C3040', 'Ground slab', 131, 8, ['C3020', 'C3030']],
  ['C3050', 'Yard paving', 131, 10, ['C3040']],
  ['D4000', 'Erect steel', 132, 12, ['C3040', 'B2010']],
  ['D4010', 'Roof covering', 132, 10, ['D4000', 'B2030']],
  ['D4020', 'Wall panels', 132, 12, ['D4000', 'B2030']],
  ['D4030', 'Loading bay doors', 132, 5, ['D4020']],
  ['D4040', 'Watertight', 132, 0, ['D4010', 'D4030']],
  ['E5000', 'First-fix wiring', 133, 10, ['D4010']],
  ['E5010', 'Lighting and power', 133, 10, ['E5000', 'B2050']],
  ['E5020', 'Plumbing', 133, 8, ['D4040']],
  ['E5030', 'Internal walls', 133, 12, ['D4040']],
  ['E5040', 'Floor finish', 133, 6, ['E5020', 'E5030']],
  ['E5050', 'Fire alarm test', 133, 3, ['E5010', 'E5030']],
  ['F6010', 'Inspection', 140, 5, ['E5040', 'E5050', 'C3050']],
  ['F6020', 'Handover', 140, 0, ['F6010']],
];

/** Midnight of a working day, counting Mondays to Fridays from the first day. */
const dayOf = (day: number): number => FIRST_DAY + (Math.floor(day / 5) * 7 + (day % 5)) * DAY;
/** Where work that begins on working day `day` starts, and where work that ends before it stops. */
const startOf = (day: number): string => xerDate(dayOf(day) + 8 * HOUR);
const endOf = (day: number): string => (day === 0 ? startOf(0) : xerDate(dayOf(day - 1) + 16 * HOUR));

/** The text of the schedule as P6 exports it. */
export function schedule(): string {
  const start = new Map<string, number>();
  const finish = new Map<string, number>();
  const at = (days: ReadonlyMap<string, number>, id: string): number => {
    const day = days.get(id);
    if (day === undefined) throw new Error(`${id} is linked to before it is listed`);
    return day;
  };
  for (const [id, , , days, after] of ACTIVITIES) {
    start.set(id, Math.max(0, ...after.map((earlier) => at(finish, earlier))));
    finish.set(id, at(start, id) + days);
  }
  const end = Math.max(...finish.values());
  const lateFinish = new Map<string, number>();
  for (const [id] of ACTIVITIES.toReversed()) {
    const next = ACTIVITIES.filter(([, , , , after]) => after.includes(id));
    lateFinish.set(id, Math.min(end, ...next.map(([later, , , days]) => at(lateFinish, later) - days)));
  }

  const uid = (id: string): number => 1000 + ACTIVITIES.findIndex(([other]) => other === id);
  const tasks = ACTIVITIES.map(([id, name, wbs, days]) => {
    const [from, to] = [at(start, id), at(finish, id)];
    const done = to <= DATA_DAY;
    const begun = from < DATA_DAY;
    const milestone = days === 0;
    // A finish milestone falls at the end of the day before; the first of all is a start milestone.
    const starts = milestone && id !== 'A1000' ? endOf(from) : startOf(from);
    const ends = milestone ? starts : endOf(to);
    const remaining = done ? 0 : begun ? to - DATA_DAY : days;
    const early = done ? null : begun ? startOf(DATA_DAY) : starts;
    const float = done ? null : (at(lateFinish, id) - to) * HOURS_PER_DAY;
    return {
      task_id: uid(id),
      proj_id: PROJECT,
      wbs_id: wbs,
      clndr_id: CALENDAR,
      task_code: id,
      task_name: name,
      task_type: milestone ? (id === 'A1000' ? 'TT_Mile' : 'TT_FinMile') : 'TT_Task',
      status_code: done ? 'TK_Complete' : begun ? 'TK_Active' : 'TK_NotStart',
      complete_pct_type: 'CP_Drtn',
      phys_complete_pct: 0,
      target_drtn_hr_cnt: days * HOURS_PER_DAY,
      remain_drtn_hr_cnt: remaining * HOURS_PER_DAY,
      total_float_hr_cnt: float,
      free_float_hr_cnt: null,
      target_start_date: starts,
      target_end_date: ends,
      act_start_date: begun ? starts : null,
      act_end_date: done ? ends : null,
      early_start_date: early,
      early_end_date: done ? null : ends,
      restart_date: early,
      reend_date: done ? null : ends,
      driving_path_flag: float === 0 ? 'Y' : 'N',
    };
  });

  return xerText([
    tableOf('PROJECT', [
      {
        proj_id: PROJECT,
        proj_short_name: 'DEPOT',
        clndr_id: CALENDAR,
        last_recalc_date: startOf(DATA_DAY),
        plan_start_date: startOf(0),
        scd_end_date: endOf(end),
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
    tableOf(
      'PROJWBS',
      WBS.map(({ id, code, name, parent }, index) => ({
        wbs_id: id,
        proj_id: PROJECT,
        seq_num: index * 10,
        proj_node_flag: parent === null ? 'Y' : 'N',
        wbs_short_name: code,
        wbs_name: name,
        parent_wbs_id: parent,
      })),
    ),
    tableOf('TASK', tasks),
    tableOf(
      'TASKPRED',
      ACTIVITIES.flatMap(([id, , , , after]) => after.map((earlier) => [earlier, id] as const)).map(
        ([earlier, later], index) => ({
          task_pred_id: 5000 + index,
          task_id: uid(later),
          pred_task_id: uid(earlier),
          proj_id: PROJECT,
          pred_proj_id: PROJECT,
          pred_type: 'PR_FS',
          lag_hr_cnt: 0,
        }),
      ),
    ),
  ]);
}

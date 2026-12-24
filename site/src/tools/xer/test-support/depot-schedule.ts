/**
 * A small schedule written out by hand for the tests: a depot extension of nine activities under
 * five WBS nodes, with a data date of Monday 16 March 2026 that leaves two activities complete,
 * one in progress and the rest still to start. Only the tests use this.
 */
import { tableOf, xerText } from './xer-text';
import type { XerTable } from './xer-text';

const PROJECT = 1;
const CALENDAR = 10;

/** Monday to Friday, 08:00 to 16:00. Day 1 is Sunday. */
const FIVE_DAY_WEEK =
  '(0||CalendarData()((0||DaysOfWeek()((0||1()())' +
  [2, 3, 4, 5, 6].map((day) => `(0||${day}()((0||0(s|08:00|f|16:00)())))`).join('') +
  '(0||7()())))))';

export interface DepotActivity {
  uid: number;
  wbs: number;
  id: string;
  name: string;
  type?: 'TT_Task' | 'TT_Mile' | 'TT_FinMile';
  status: 'TK_Complete' | 'TK_Active' | 'TK_NotStart';
  /** Original and remaining duration, in hours. */
  original: number;
  remaining: number;
  /** Total float in hours; null where P6 leaves it empty. */
  float: number | null;
  actualStart?: string;
  actualFinish?: string;
  earlyStart?: string;
  earlyFinish?: string;
  constraint?: { type: string; date: string };
}

const activities: DepotActivity[] = [
  {
    uid: 1000,
    wbs: 100,
    id: 'A1000',
    name: 'Notice to proceed',
    type: 'TT_Mile',
    status: 'TK_Complete',
    original: 0,
    remaining: 0,
    float: null,
    actualStart: '2026-03-02 08:00',
    actualFinish: '2026-03-02 08:00',
  },
  {
    uid: 1010,
    wbs: 110,
    id: 'A1010',
    name: 'Prepare drawings',
    status: 'TK_Complete',
    original: 40,
    remaining: 0,
    float: null,
    actualStart: '2026-03-02 08:00',
    actualFinish: '2026-03-06 16:00',
  },
  {
    uid: 1020,
    wbs: 110,
    id: 'A1020',
    name: 'Client approval',
    status: 'TK_Active',
    original: 80,
    remaining: 40,
    float: 0,
    actualStart: '2026-03-09 08:00',
    earlyStart: '2026-03-16 08:00',
    earlyFinish: '2026-03-20 16:00',
  },
  {
    uid: 2000,
    wbs: 121,
    id: 'A2000',
    name: 'Excavate foundations',
    status: 'TK_NotStart',
    original: 80,
    remaining: 80,
    float: 0,
    earlyStart: '2026-03-23 08:00',
    earlyFinish: '2026-04-03 16:00',
  },
  {
    uid: 2010,
    wbs: 121,
    id: 'A2010',
    name: 'Pour footings',
    status: 'TK_NotStart',
    original: 40,
    remaining: 40,
    float: 0,
    earlyStart: '2026-04-06 08:00',
    earlyFinish: '2026-04-10 16:00',
    constraint: { type: 'CS_MSOA', date: '2026-04-06 08:00' },
  },
  {
    uid: 3000,
    wbs: 122,
    id: 'A3000',
    name: 'Erect steel frame',
    status: 'TK_NotStart',
    original: 120,
    remaining: 120,
    float: 0,
    earlyStart: '2026-04-13 08:00',
    earlyFinish: '2026-05-01 16:00',
  },
  {
    uid: 3010,
    wbs: 122,
    id: 'A3010',
    name: 'Roof covering',
    status: 'TK_NotStart',
    original: 60,
    remaining: 60,
    float: 52,
    earlyStart: '2026-04-13 08:00',
    earlyFinish: '2026-04-22 12:00',
  },
  {
    uid: 3020,
    wbs: 120,
    id: 'A3020',
    name: 'Site fencing',
    status: 'TK_NotStart',
    original: 16,
    remaining: 16,
    float: 200,
    earlyStart: '2026-03-23 08:00',
    earlyFinish: '2026-03-24 16:00',
  },
  {
    uid: 9000,
    wbs: 100,
    id: 'A9000',
    name: 'Handover',
    type: 'TT_FinMile',
    status: 'TK_NotStart',
    original: 0,
    remaining: 0,
    float: 0,
    earlyStart: '2026-05-01 16:00',
    earlyFinish: '2026-05-01 16:00',
  },
];

/** Finish to start, in the order the work is done. */
const logic: readonly [predecessor: number, successor: number][] = [
  [1000, 1010],
  [1010, 1020],
  [1020, 2000],
  [2000, 2010],
  [2010, 3000],
  [2010, 3010],
  [3000, 9000],
];

function taskTable(rows: readonly DepotActivity[]): XerTable {
  return tableOf(
    'TASK',
    rows.map((activity) => ({
      task_id: activity.uid,
      proj_id: PROJECT,
      wbs_id: activity.wbs,
      clndr_id: CALENDAR,
      task_code: activity.id,
      task_name: activity.name,
      task_type: activity.type ?? 'TT_Task',
      status_code: activity.status,
      complete_pct_type: 'CP_Drtn',
      phys_complete_pct: 0,
      target_drtn_hr_cnt: activity.original,
      remain_drtn_hr_cnt: activity.remaining,
      total_float_hr_cnt: activity.float,
      free_float_hr_cnt: activity.float,
      target_start_date: activity.actualStart ?? activity.earlyStart ?? null,
      target_end_date: activity.actualFinish ?? activity.earlyFinish ?? null,
      act_start_date: activity.actualStart ?? null,
      act_end_date: activity.actualFinish ?? null,
      early_start_date: activity.earlyStart ?? null,
      early_end_date: activity.earlyFinish ?? null,
      restart_date: activity.earlyStart ?? null,
      reend_date: activity.earlyFinish ?? null,
      cstr_type: activity.constraint?.type ?? null,
      cstr_date: activity.constraint?.date ?? null,
      driving_path_flag: activity.float === 0 ? 'Y' : 'N',
    })),
  );
}

/** What a test changes in the schedule before it is written, as a later update of it might differ. */
export interface DepotChanges {
  /** Fields to change, or 'delete' to leave the activity out, by Activity ID. */
  edits?: Readonly<Record<string, Partial<DepotActivity> | 'delete'>>;
  /** Further activities. */
  added?: readonly DepotActivity[];
  /** Another data date, written as the file writes it. */
  dataDate?: string;
}

/** The text of the depot schedule as an XER file, with `changes` applied. */
export function depotXer({ edits = {}, added = [], dataDate = '2026-03-16 08:00' }: DepotChanges = {}): string {
  const rows = [...activities, ...added].flatMap((activity) => {
    const edit = edits[activity.id];
    if (edit === 'delete') return [];
    return [edit === undefined ? activity : { ...activity, ...edit }];
  });
  const uids = new Set(rows.map((activity) => activity.uid));
  return xerText([
    tableOf('PROJECT', [
      {
        proj_id: PROJECT,
        proj_short_name: 'DEPOT',
        clndr_id: CALENDAR,
        last_recalc_date: dataDate,
        plan_start_date: '2026-03-02 08:00',
        scd_end_date: '2026-05-01 16:00',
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
        day_hr_cnt: 8,
        week_hr_cnt: 40,
        clndr_data: FIVE_DAY_WEEK,
      },
    ]),
    tableOf('PROJWBS', [
      { wbs_id: 100, proj_id: PROJECT, seq_num: 0, proj_node_flag: 'Y', wbs_short_name: 'DEPOT', wbs_name: 'Depot extension', parent_wbs_id: null },
      { wbs_id: 110, proj_id: PROJECT, seq_num: 10, proj_node_flag: 'N', wbs_short_name: 'DES', wbs_name: 'Design', parent_wbs_id: 100 },
      { wbs_id: 120, proj_id: PROJECT, seq_num: 20, proj_node_flag: 'N', wbs_short_name: 'CON', wbs_name: 'Construction', parent_wbs_id: 100 },
      { wbs_id: 121, proj_id: PROJECT, seq_num: 10, proj_node_flag: 'N', wbs_short_name: 'SUB', wbs_name: 'Substructure', parent_wbs_id: 120 },
      { wbs_id: 122, proj_id: PROJECT, seq_num: 20, proj_node_flag: 'N', wbs_short_name: 'SUP', wbs_name: 'Superstructure', parent_wbs_id: 120 },
    ]),
    taskTable(rows),
    tableOf(
      'TASKPRED',
      logic
        .filter(([predecessor, successor]) => uids.has(predecessor) && uids.has(successor))
        .map(([predecessor, successor], index) => ({
          task_pred_id: 5000 + index,
          task_id: successor,
          pred_task_id: predecessor,
          proj_id: PROJECT,
          pred_proj_id: PROJECT,
          pred_type: 'PR_FS',
          lag_hr_cnt: 0,
        })),
    ),
  ]);
}

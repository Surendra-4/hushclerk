import { calendarData, removeRows, renumber, rowWhere, type XerDraft, type XerRow } from './xer-draft';

/**
 * A small schedule written by hand, in two versions.
 *
 * Calendar 1, "Standard 5 Day": Monday to Friday, 08:00-12:00 and 13:00-17:00, 8 hours a day,
 * with Friday 3 April 2026 a holiday. Calendar 2, "7 Day": every day 07:00-17:00, 10 hours a day.
 *
 *     TOWER-U1  Tower Project
 *       A1000 Notice to proceed (start milestone, complete)      A1070 Site management (level of effort)
 *       SUB  Substructure
 *         A1010 Excavation (complete)   A1020 Foundations (in progress, critical)
 *       SUP  Superstructure
 *         A1050 MEP rough-in level 1 (calendar 2, 5 days of float)
 *         L1  Level 1
 *           A1030 Columns level 1   A1040 Slab level 1   A1060 Level 1 inspection (finish milestone)
 */

const WEEKDAYS = [2, 3, 4, 5, 6];
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

function task(uid: number, activityId: string, name: string, fields: XerRow): XerRow {
  return {
    task_id: uid,
    proj_id: 100,
    wbs_id: 1000,
    clndr_id: 1,
    task_code: activityId,
    task_name: name,
    task_type: 'TT_Task',
    status_code: 'TK_NotStart',
    complete_pct_type: 'CP_Drtn',
    phys_complete_pct: 0,
    target_drtn_hr_cnt: 0,
    remain_drtn_hr_cnt: 0,
    total_float_hr_cnt: '',
    free_float_hr_cnt: '',
    act_start_date: '',
    act_end_date: '',
    early_start_date: '',
    early_end_date: '',
    late_start_date: '',
    late_end_date: '',
    restart_date: '',
    reend_date: '',
    target_start_date: '',
    target_end_date: '',
    cstr_type: '',
    cstr_date: '',
    cstr_type2: '',
    cstr_date2: '',
    driving_path_flag: 'N',
    ...fields,
  };
}

function link(uid: number, predecessorUid: number, successorUid: number, type: string, lagHours: number): XerRow {
  return {
    task_pred_id: uid,
    task_id: successorUid,
    pred_task_id: predecessorUid,
    proj_id: 100,
    pred_proj_id: 100,
    pred_type: type,
    lag_hr_cnt: lagHours,
  };
}

/** The first version: update 1, data date Monday 2 March 2026. */
export function towerUpdate1(): XerDraft {
  return {
    header: ['19.12', '2026-03-03', 'Project', 'planner', 'Pat Planner', 'dbxDatabaseNoName', 'Project Management', 'USD'],
    tables: {
      CALENDAR: [
        {
          clndr_id: 1,
          default_flag: 'Y',
          clndr_name: 'Standard 5 Day',
          proj_id: '',
          base_clndr_id: '',
          clndr_type: 'CA_Base',
          day_hr_cnt: 8,
          week_hr_cnt: 40,
          clndr_data: calendarData(WEEKDAYS, [['08:00', '12:00'], ['13:00', '17:00']], ['2026-04-03']),
        },
        {
          clndr_id: 2,
          default_flag: 'N',
          clndr_name: '7 Day',
          proj_id: '',
          base_clndr_id: '',
          clndr_type: 'CA_Base',
          day_hr_cnt: 10,
          week_hr_cnt: 70,
          clndr_data: calendarData(EVERY_DAY, [['07:00', '17:00']], []),
        },
      ],
      PROJECT: [
        {
          proj_id: 100,
          proj_short_name: 'TOWER-U1',
          clndr_id: 1,
          last_recalc_date: '2026-03-02 08:00',
          plan_start_date: '2026-01-05 08:00',
          plan_end_date: '',
          scd_end_date: '2026-04-13 17:00',
          critical_path_type: 'CT_TotFloat',
          critical_drtn_hr_cnt: 0,
          name_sep_char: '.',
          export_flag: 'Y',
        },
      ],
      PROJWBS: [
        { wbs_id: 1000, proj_id: 100, seq_num: 0, proj_node_flag: 'Y', wbs_short_name: 'TOWER-U1', wbs_name: 'Tower Project', parent_wbs_id: '' },
        { wbs_id: 1001, proj_id: 100, seq_num: 10, proj_node_flag: 'N', wbs_short_name: 'SUB', wbs_name: 'Substructure', parent_wbs_id: 1000 },
        { wbs_id: 1002, proj_id: 100, seq_num: 20, proj_node_flag: 'N', wbs_short_name: 'SUP', wbs_name: 'Superstructure', parent_wbs_id: 1000 },
        { wbs_id: 1003, proj_id: 100, seq_num: 10, proj_node_flag: 'N', wbs_short_name: 'L1', wbs_name: 'Level 1', parent_wbs_id: 1002 },
      ],
      TASK: [
        task(2000, 'A1000', 'Notice to proceed', {
          task_type: 'TT_Mile',
          status_code: 'TK_Complete',
          act_start_date: '2026-01-05 08:00',
          act_end_date: '2026-01-05 08:00',
          early_start_date: '2026-03-02 08:00',
          early_end_date: '2026-03-02 08:00',
          target_start_date: '2026-01-05 08:00',
          target_end_date: '2026-01-05 08:00',
        }),
        task(2010, 'A1010', 'Excavation', {
          wbs_id: 1001,
          status_code: 'TK_Complete',
          target_drtn_hr_cnt: 160,
          act_start_date: '2026-01-05 08:00',
          act_end_date: '2026-01-30 17:00',
          early_start_date: '2026-03-02 08:00',
          early_end_date: '2026-03-02 08:00',
          target_start_date: '2026-01-05 08:00',
          target_end_date: '2026-01-30 17:00',
        }),
        task(2020, 'A1020', 'Foundations', {
          wbs_id: 1001,
          status_code: 'TK_Active',
          target_drtn_hr_cnt: 200,
          remain_drtn_hr_cnt: 80,
          total_float_hr_cnt: 0,
          free_float_hr_cnt: 0,
          act_start_date: '2026-02-02 08:00',
          early_start_date: '2026-03-02 08:00',
          early_end_date: '2026-03-13 17:00',
          late_start_date: '2026-03-02 08:00',
          late_end_date: '2026-03-13 17:00',
          restart_date: '2026-03-02 08:00',
          reend_date: '2026-03-13 17:00',
          target_start_date: '2026-02-02 08:00',
          target_end_date: '2026-03-06 17:00',
        }),
        task(2030, 'A1030', 'Columns level 1', {
          wbs_id: 1003,
          target_drtn_hr_cnt: 80,
          remain_drtn_hr_cnt: 80,
          total_float_hr_cnt: 0,
          free_float_hr_cnt: 0,
          early_start_date: '2026-03-16 08:00',
          early_end_date: '2026-03-27 17:00',
          late_start_date: '2026-03-16 08:00',
          late_end_date: '2026-03-27 17:00',
          restart_date: '2026-03-16 08:00',
          reend_date: '2026-03-27 17:00',
          target_start_date: '2026-03-16 08:00',
          target_end_date: '2026-03-27 17:00',
        }),
        task(2040, 'A1040', 'Slab level 1', {
          wbs_id: 1003,
          target_drtn_hr_cnt: 80,
          remain_drtn_hr_cnt: 80,
          total_float_hr_cnt: 0,
          free_float_hr_cnt: 0,
          early_start_date: '2026-03-30 08:00',
          early_end_date: '2026-04-13 17:00',
          late_start_date: '2026-03-30 08:00',
          late_end_date: '2026-04-13 17:00',
          restart_date: '2026-03-30 08:00',
          reend_date: '2026-04-13 17:00',
          target_start_date: '2026-03-30 08:00',
          target_end_date: '2026-04-13 17:00',
        }),
        task(2050, 'A1050', 'MEP rough-in level 1', {
          wbs_id: 1002,
          clndr_id: 2,
          target_drtn_hr_cnt: 40,
          remain_drtn_hr_cnt: 40,
          total_float_hr_cnt: 50,
          free_float_hr_cnt: 50,
          early_start_date: '2026-03-18 07:00',
          early_end_date: '2026-03-21 17:00',
          late_start_date: '2026-04-10 07:00',
          late_end_date: '2026-04-13 17:00',
          restart_date: '2026-03-18 07:00',
          reend_date: '2026-03-21 17:00',
          target_start_date: '2026-03-18 07:00',
          target_end_date: '2026-03-21 17:00',
        }),
        task(2060, 'A1060', 'Level 1 inspection', {
          wbs_id: 1003,
          task_type: 'TT_FinMile',
          total_float_hr_cnt: 0,
          free_float_hr_cnt: 0,
          early_start_date: '2026-04-13 17:00',
          early_end_date: '2026-04-13 17:00',
          late_start_date: '2026-04-13 17:00',
          late_end_date: '2026-04-13 17:00',
          restart_date: '2026-04-13 17:00',
          reend_date: '2026-04-13 17:00',
          target_start_date: '2026-04-13 17:00',
          target_end_date: '2026-04-13 17:00',
        }),
        task(2070, 'A1070', 'Site management', {
          task_type: 'TT_LOE',
          status_code: 'TK_Active',
          target_drtn_hr_cnt: 560,
          remain_drtn_hr_cnt: 240,
          act_start_date: '2026-01-05 08:00',
          early_start_date: '2026-03-02 08:00',
          early_end_date: '2026-04-13 17:00',
          restart_date: '2026-03-02 08:00',
          reend_date: '2026-04-13 17:00',
          target_start_date: '2026-01-05 08:00',
          target_end_date: '2026-04-13 17:00',
        }),
      ],
      TASKPRED: [
        link(3001, 2000, 2010, 'PR_FS', 0),
        link(3002, 2010, 2020, 'PR_FS', 0),
        link(3003, 2020, 2030, 'PR_FS', 0),
        link(3004, 2030, 2040, 'PR_FS', 0),
        link(3005, 2030, 2050, 'PR_SS', 16),
        link(3006, 2040, 2060, 'PR_FS', 0),
        link(3007, 2050, 2060, 'PR_FF', 0),
        link(3008, 2000, 2070, 'PR_SS', 0),
        link(3009, 2060, 2070, 'PR_FF', 0),
      ],
    },
  };
}

/**
 * The second version: update 2, data date Monday 30 March 2026, exported from another database,
 * so every row key differs, under the Project ID TOWER-U2. Against update 1:
 *
 * - A1020 finished on 17 March, two working days after its forecast of 13 March.
 * - A1030 has not started and moved to the data date; its late dates stayed, so it has -10 days of float.
 * - A1040 moved with it and is now on the 7 Day calendar.
 * - A1050 grew from 40 to 60 hours, moved, lost its float and is now under Level 1.
 * - A1060 was renamed, made a start milestone, given a Finish On or Before constraint, and moved.
 * - A1070 was deleted and A1080 added.
 * - Logic: A1030 to A1050 has a lag of 24 hours instead of 16, A1050 to A1060 is FS instead of FF,
 *   A1040 to A1060 is gone, A1030 to A1080 is new, and the two relationships of A1070 went with it.
 */
export function towerUpdate2(): XerDraft {
  const draft = towerUpdate1();
  const activity = (activityId: string): XerRow => rowWhere(draft, 'TASK', 'task_code', activityId);

  draft.header[1] = '2026-03-31';
  Object.assign(draft.tables.PROJECT[0], {
    proj_short_name: 'TOWER-U2',
    last_recalc_date: '2026-03-30 08:00',
    scd_end_date: '2026-04-27 17:00',
  });
  rowWhere(draft, 'PROJWBS', 'wbs_id', 1000).wbs_short_name = 'TOWER-U2';

  for (const complete of ['A1000', 'A1010']) {
    Object.assign(activity(complete), { early_start_date: '2026-03-30 08:00', early_end_date: '2026-03-30 08:00' });
  }
  Object.assign(activity('A1020'), {
    status_code: 'TK_Complete',
    remain_drtn_hr_cnt: 0,
    total_float_hr_cnt: '',
    free_float_hr_cnt: '',
    act_end_date: '2026-03-17 17:00',
    early_start_date: '2026-03-30 08:00',
    early_end_date: '2026-03-30 08:00',
    late_start_date: '',
    late_end_date: '',
    restart_date: '',
    reend_date: '',
  });
  Object.assign(activity('A1030'), {
    total_float_hr_cnt: -80,
    early_start_date: '2026-03-30 08:00',
    early_end_date: '2026-04-13 17:00',
    restart_date: '2026-03-30 08:00',
    reend_date: '2026-04-13 17:00',
  });
  Object.assign(activity('A1040'), {
    clndr_id: 2,
    early_start_date: '2026-04-14 08:00',
    early_end_date: '2026-04-27 17:00',
    late_start_date: '2026-04-14 08:00',
    late_end_date: '2026-04-27 17:00',
    restart_date: '2026-04-14 08:00',
    reend_date: '2026-04-27 17:00',
  });
  Object.assign(activity('A1050'), {
    wbs_id: 1003,
    target_drtn_hr_cnt: 60,
    remain_drtn_hr_cnt: 60,
    total_float_hr_cnt: 0,
    free_float_hr_cnt: 0,
    early_start_date: '2026-04-02 07:00',
    early_end_date: '2026-04-07 17:00',
    late_start_date: '2026-04-02 07:00',
    late_end_date: '2026-04-07 17:00',
    restart_date: '2026-04-02 07:00',
    reend_date: '2026-04-07 17:00',
  });
  Object.assign(activity('A1060'), {
    task_name: 'Level 1 inspection and sign-off',
    task_type: 'TT_Mile',
    cstr_type: 'CS_MEOB',
    cstr_date: '2026-05-15 17:00',
    early_start_date: '2026-04-27 17:00',
    early_end_date: '2026-04-27 17:00',
    late_start_date: '2026-04-27 17:00',
    late_end_date: '2026-04-27 17:00',
    restart_date: '2026-04-27 17:00',
    reend_date: '2026-04-27 17:00',
  });

  removeRows(draft, 'TASK', 'task_code', 'A1070');
  removeRows(draft, 'TASKPRED', 'task_id', 2070);
  draft.tables.TASK.push(
    task(2080, 'A1080', 'Facade mock-up', {
      wbs_id: 1002,
      target_drtn_hr_cnt: 40,
      remain_drtn_hr_cnt: 40,
      total_float_hr_cnt: 40,
      free_float_hr_cnt: 40,
      early_start_date: '2026-04-14 08:00',
      early_end_date: '2026-04-20 17:00',
      late_start_date: '2026-04-21 08:00',
      late_end_date: '2026-04-27 17:00',
      restart_date: '2026-04-14 08:00',
      reend_date: '2026-04-20 17:00',
      target_start_date: '2026-04-14 08:00',
      target_end_date: '2026-04-20 17:00',
    }),
  );

  rowWhere(draft, 'TASKPRED', 'task_pred_id', 3005).lag_hr_cnt = 24;
  rowWhere(draft, 'TASKPRED', 'task_pred_id', 3007).pred_type = 'PR_FS';
  removeRows(draft, 'TASKPRED', 'task_pred_id', 3006);
  draft.tables.TASKPRED.push(link(3010, 2030, 2080, 'PR_FS', 0));

  renumber(draft, 5000);
  return draft;
}

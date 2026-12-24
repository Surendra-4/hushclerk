/**
 * Measures how long reading a schedule takes and how much memory the result holds: for the
 * largest sample of the corpus, and for a generated schedule of 100,000 activities (or the
 * number given), which is larger than any real one is likely to be.
 *
 * Run on the server, from the project folder; --expose-gc is what makes the memory figures mean
 * something:
 *
 *     npx tsx --expose-gc packages/xer/scripts/measure.ts [activities]
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildOutline, drivingPath, indexXerFile, readXer } from '../src/index';

const LARGEST_SAMPLE = fileURLToPath(
  new URL('../corpus/MutahirAbbas__xer-checker/data__CCA_R03_dt_24Oct11SC.xer', import.meta.url),
);

const TASK_FIELDS =
  'task_id proj_id wbs_id clndr_id phys_complete_pct rev_fdbk_flag est_wt lock_plan_flag auto_compute_act_flag ' +
  'complete_pct_type task_type duration_type status_code task_code task_name rsrc_id total_float_hr_cnt ' +
  'free_float_hr_cnt remain_drtn_hr_cnt act_work_qty remain_work_qty target_work_qty target_drtn_hr_cnt ' +
  'target_equip_qty act_equip_qty remain_equip_qty cstr_date act_start_date act_end_date late_start_date ' +
  'late_end_date expect_end_date early_start_date early_end_date restart_date reend_date target_start_date ' +
  'target_end_date rem_late_start_date rem_late_end_date cstr_type priority_type suspend_date resume_date ' +
  'float_path float_path_order guid tmpl_guid cstr_date2 cstr_type2 driving_path_flag act_this_per_work_qty ' +
  'act_this_per_equip_qty external_early_start_date external_late_end_date create_date update_date create_user ' +
  'update_user location_id';

const WEEK =
  '(0||CalendarData()((0||DaysOfWeek()((0||1()())' +
  [2, 3, 4, 5, 6].map((day) => `(0||${day}()((0||0(s|08:00|f|12:00)())(0||1(s|13:00|f|17:00)())))`).join('') +
  '(0||7()())))(0||Exceptions()(' +
  Array.from({ length: 60 }, (_, i) => `(0||${i}(d|${46000 + i * 61})())`).join('') +
  '))))';

function stamp(time: number): string {
  return new Date(time).toISOString().slice(0, 16).replace('T', ' ');
}

/**
 * A schedule of the given size in P6's own layout: every TASK field P6 23.12 writes, two
 * relationships and one assignment, one activity code and one user field value per activity,
 * and a WBS of one node per fifty activities. The dates are a plain sequence of working weeks,
 * so the calendar arithmetic has real work to do; it is not a schedule P6 would calculate.
 */
function generate(activities: number): Uint8Array {
  const DAY = 86_400_000;
  const start = Date.UTC(2026, 0, 5, 8);
  const lines: string[] = [
    'ERMHDR\t23.12\t2026-01-05\tProject\tadmin\tAdministrator\tdbxDatabaseNoName\tProject Management\tUSD',
    '%T\tPROJECT',
    '%F\tproj_id\tproj_short_name\tclndr_id\tcritical_drtn_hr_cnt\tlast_recalc_date\tplan_start_date\tscd_end_date\tname_sep_char\tcritical_path_type\texport_flag',
    `%R\t1\tBIG\t1\t0\t${stamp(start)}\t${stamp(start)}\t${stamp(start + (activities / 8 + 7) * DAY + 9 * 3_600_000)}\t.\tCT_TotFloat\tY`,
    '%T\tCALENDAR',
    '%F\tclndr_id\tdefault_flag\tclndr_name\tproj_id\tbase_clndr_id\tlast_chng_date\tclndr_type\tday_hr_cnt\tweek_hr_cnt\tmonth_hr_cnt\tyear_hr_cnt\trsrc_private\tclndr_data',
    `%R\t1\tY\tStandard\t\t\t2026-01-05 00:00\tCA_Base\t8\t40\t172\t2000\tN\t${WEEK}`,
    '%T\tSCHEDOPTIONS',
    '%F\tschedoptions_id\tproj_id\tsched_retained_logic\tsched_progress_override\tsched_calendar_on_relationship_lag\tsched_float_type',
    '%R\t1\t1\tY\tN\trcal_Predecessor\tFT_FF',
    '%T\tPROJWBS',
    '%F\twbs_id\tproj_id\tobs_id\tseq_num\test_wt\tproj_node_flag\tsum_data_flag\tstatus_code\twbs_short_name\twbs_name\tphase_id\tparent_wbs_id',
    '%R\t1\t1\t1\t1\t1\tY\tN\tWS_Open\tBIG\tGenerated schedule\t\t',
  ];
  const nodes = Math.ceil(activities / 50);
  const areas = Math.ceil(nodes / 20);
  for (let area = 0; area < areas; area++) lines.push(`%R\t${10 + area}\t1\t1\t${area}\t1\tN\tN\tWS_Open\tA${area}\tArea ${area}\t\t1`);
  for (let node = 0; node < nodes; node++) {
    lines.push(`%R\t${10 + areas + node}\t1\t1\t${node}\t1\tN\tN\tWS_Open\tW${node}\tWork package ${node}\t\t${10 + Math.floor(node / 20)}`);
  }

  lines.push('%T\tACTVTYPE', '%F\tactv_code_type_id\tactv_short_len\tseq_num\tactv_code_type\tproj_id\tactv_code_type_scope', '%R\t1\t6\t1\tDiscipline\t\tAS_Global');
  lines.push('%T\tUDFTYPE', '%F\tudf_type_id\ttable_name\tudf_type_name\tudf_type_label\tlogical_data_type', '%R\t1\tTASK\tuser_field_1\tDrawing\tFT_TEXT');

  lines.push('%T\tTASK', `%F\t${TASK_FIELDS.split(' ').join('\t')}`);
  for (let i = 0; i < activities; i++) {
    // Eight activities start each working day and last three days.
    const day = Math.floor(i / 8);
    const from = start + (day + 2 * Math.floor(day / 5)) * DAY;
    const until = from + (day % 5 >= 3 ? 4 : 2) * DAY + 9 * 3_600_000;
    const done = i < activities / 10;
    const status = done ? 'TK_Complete' : 'TK_NotStart';
    const early = `${stamp(from)}\t${stamp(until)}`;
    lines.push(
      `%R\t${1000 + i}\t1\t${10 + areas + Math.floor(i / 50)}\t1\t0\tN\t1\tN\tN\tCP_Drtn\tTT_Task\tDT_FixedDUR2\t${status}\tA${100000 + i * 10}\t` +
        `Install, test and hand over item ${i} of the generated schedule\t\t${done ? '' : i % 7}\t${done ? '' : 0}\t${done ? 0 : 24}\t0\t0\t0\t24\t0\t0\t0\t\t` +
        `${done ? early : '\t'}\t${done ? '\t' : early}\t\t${early}\t${done ? '\t' : early}\t${early}\t${done ? '\t' : early}\t\tPT_Normal\t\t\t\t\t` +
        `gU1d${String(i).padStart(18, '0')}\t\t\t\tN\t0\t0\t\t\t2026-01-05 09:00\t2026-01-05 09:00\tadmin\tadmin\t`,
    );
  }

  lines.push('%T\tACTVCODE', '%F\tactv_code_id\tparent_actv_code_id\tactv_code_type_id\tactv_code_name\tshort_name\tseq_num');
  for (let code = 0; code < 20; code++) lines.push(`%R\t${code + 1}\t\t1\tDiscipline ${code}\tD${code}\t${code}`);

  lines.push('%T\tTASKPRED', '%F\ttask_pred_id\ttask_id\tpred_task_id\tproj_id\tpred_proj_id\tpred_type\tlag_hr_cnt\tcomments\tfloat_path\taref\tarls');
  let link = 1;
  for (let i = 8; i < activities; i++) {
    lines.push(`%R\t${link++}\t${1000 + i}\t${1000 + i - 8}\t1\t1\tPR_FS\t0\t\t\t\t`);
    lines.push(`%R\t${link++}\t${1000 + i}\t${1000 + i - 1 - (i % 5)}\t1\t1\tPR_SS\t8\t\t\t\t`);
  }

  lines.push('%T\tTASKRSRC', '%F\ttaskrsrc_id\ttask_id\tproj_id\trsrc_id\tremain_qty\ttarget_qty\tact_reg_qty\tact_ot_qty\ttarget_cost\tact_reg_cost\tact_ot_cost\tremain_cost\ttarget_start_date\ttarget_end_date\trsrc_type');
  for (let i = 0; i < activities; i++) lines.push(`%R\t${i + 1}\t${1000 + i}\t1\t\t24\t24\t0\t0\t1200.00\t0\t0\t1200.00\t2026-01-05 08:00\t2026-01-07 17:00\tRT_Labor`);

  lines.push('%T\tTASKACTV', '%F\ttask_id\tactv_code_type_id\tactv_code_id\tproj_id');
  for (let i = 0; i < activities; i++) lines.push(`%R\t${1000 + i}\t1\t${(i % 20) + 1}\t1`);

  lines.push('%T\tUDFVALUE', '%F\tudf_type_id\tfk_id\tproj_id\tudf_date\tudf_number\tudf_text\tudf_code_id');
  for (let i = 0; i < activities; i++) lines.push(`%R\t1\t${1000 + i}\t1\t\t\tDWG-${i}\t`);

  lines.push('%E', '');
  return new TextEncoder().encode(lines.join('\r\n'));
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(0)} MB`;
}

function collect(): void {
  if (typeof globalThis.gc === 'function') globalThis.gc();
}

/**
 * Runs a function and returns its result with the processor time it took, in milliseconds. On a
 * server shared with other work the wall clock says more about the neighbours than about the code.
 */
function time<T>(run: () => T): [T, number] {
  const from = process.cpuUsage();
  const result = run();
  const spent = process.cpuUsage(from);
  return [result, (spent.user + spent.system) / 1000];
}

function measure(label: string, bytes: Uint8Array): void {
  // Warm up once, so that the figures are of compiled code as in a worker that has read a file before.
  readXer(bytes);
  const times: number[] = [];
  for (let run = 0; run < 4; run++) {
    collect();
    times.push(time(() => readXer(bytes))[1]);
  }
  collect();
  const before = process.memoryUsage().heapUsed;
  const [file, elapsed] = time(() => readXer(bytes));
  collect();
  const held = process.memoryUsage().heapUsed - before;
  times.push(elapsed);
  times.sort((a, b) => a - b);

  const [project] = file.projects;
  const [index, indexTime] = time(() => indexXerFile(file));
  const [outline, outlineTime] = time(() => buildOutline(project));
  const [path, pathTime] = time(() => drivingPath(index, { projectUid: project.uid }));
  const [, cloneTime] = time(() => structuredClone(file));

  const write = (text: string): void => void process.stdout.write(`${text}\n`);
  write(`${label}: ${megabytes(bytes.length)}, ${project.activities.length} activities, ${project.relationships.length} relationships (times are processor time)`);
  write(`  readXer             ${times[2].toFixed(0)} ms, median of 5 (fastest ${times[0].toFixed(0)}, slowest ${times[4].toFixed(0)})`);
  write(`  model held in heap  ${megabytes(held)}`);
  write(`  warnings            ${file.warnings.map((warning) => `${warning.code} ${warning.count}`).join(', ') || 'none'}`);
  write(`  indexXerFile        ${indexTime.toFixed(0)} ms`);
  write(`  buildOutline        ${outlineTime.toFixed(0)} ms for ${outline.rows.length} rows`);
  write(`  drivingPath         ${pathTime.toFixed(0)} ms for ${path.activityUids.length} activities`);
  write(`  structuredClone     ${cloneTime.toFixed(0)} ms (what posting the whole file from a worker costs)`);
}

if (typeof globalThis.gc !== 'function') {
  process.stderr.write('Run with --expose-gc: without it the memory figure includes garbage.\n');
}
if (existsSync(LARGEST_SAMPLE)) measure('largest sample', new Uint8Array(readFileSync(LARGEST_SAMPLE)));
else process.stderr.write('The corpus is not here; run scripts/fetch-corpus.sh for the largest sample.\n');

const activities = Number(process.argv[2] ?? 100_000);
const [generated, generationTime] = time(() => generate(activities));
process.stdout.write(`generated ${activities} activities in ${generationTime.toFixed(0)} ms\n`);
measure('generated', generated);
process.stdout.write(`peak resident memory of this process ${megabytes(process.resourceUsage().maxRSS * 1024)}\n`);

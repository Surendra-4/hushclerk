"""Dumps what the Python `xerparser` package reads from each corpus file, for cross-check.ts.

Run on the server, from the project folder, in isolated mode because the corpus is untrusted:

    .venv/bin/python -I packages/xer/scripts/oracle-dump.py packages/xer/corpus packages/xer/.tmp/oracle

Each .xer gets one JSON file with two layers. `tables` holds the rows of the tables the model is
built from, as the strings xerparser's own tokenizer cut out of the file: that layer exists for
every file that starts with ERMHDR. `model` holds the values xerparser derives per activity
(start, finish, critical, percent complete), and exists only where its object model loads: it
insists on tables and fields that files from other tools often lack.
"""

import json
import os
import sys
import traceback

from xerparser import Xer, file_reader, parser

TABLE_FIELDS = {
    "PROJECT": [
        "proj_id", "proj_short_name", "clndr_id", "last_recalc_date", "plan_start_date", "plan_end_date",
        "scd_end_date", "critical_path_type", "critical_drtn_hr_cnt", "export_flag",
    ],
    "PROJWBS": ["wbs_id", "proj_id", "parent_wbs_id", "seq_num", "proj_node_flag", "wbs_short_name", "wbs_name"],
    "TASK": [
        "task_id", "proj_id", "wbs_id", "clndr_id", "task_code", "task_name", "task_type", "status_code",
        "complete_pct_type", "phys_complete_pct", "target_start_date", "target_end_date", "act_start_date",
        "act_end_date", "early_start_date", "early_end_date", "late_start_date", "late_end_date",
        "restart_date", "reend_date", "rem_late_start_date", "rem_late_end_date", "expect_end_date",
        "suspend_date", "resume_date", "external_early_start_date", "external_late_end_date", "cstr_type",
        "cstr_date", "cstr_type2", "cstr_date2", "target_drtn_hr_cnt", "remain_drtn_hr_cnt",
        "total_float_hr_cnt", "free_float_hr_cnt", "driving_path_flag", "float_path", "float_path_order",
        "target_work_qty", "act_work_qty", "remain_work_qty", "target_equip_qty", "act_equip_qty",
        "remain_equip_qty",
    ],
    "TASKPRED": ["task_pred_id", "task_id", "pred_task_id", "pred_type", "lag_hr_cnt"],
    "CALENDAR": ["clndr_id", "clndr_name", "clndr_type", "day_hr_cnt", "base_clndr_id"],
    "TASKRSRC": [
        "taskrsrc_id", "task_id", "rsrc_id", "target_qty", "remain_qty", "act_reg_qty", "act_ot_qty",
        "target_cost", "remain_cost", "act_reg_cost", "act_ot_cost",
    ],
}


def stamp(value):
    return None if value is None else value.strftime("%Y-%m-%d %H:%M")


def attempt(read):
    """A derived value, or the reason xerparser could not give one."""
    try:
        return read()
    except Exception as error:  # the oracle raises on activities without dates
        return {"error": type(error).__name__}


def model_layer(xer):
    activities = {}
    for uid, task in xer.tasks.items():
        activities[uid] = {
            "start": attempt(lambda: stamp(task.start)),
            "finish": attempt(lambda: stamp(task.finish)),
            "is_critical": task.is_critical,
            "is_longest_path": task.is_longest_path,
            "percent_complete": attempt(lambda: task.percent_complete),
            "total_float_hr_cnt": task.total_float_hr_cnt,
            "free_float_hr_cnt": task.free_float_hr_cnt,
            "target_drtn_hr_cnt": task.target_drtn_hr_cnt,
            "remain_drtn_hr_cnt": task.remain_drtn_hr_cnt,
            "early_start_date": stamp(task.early_start_date),
            "early_end_date": stamp(task.early_end_date),
            "late_start_date": stamp(task.late_start_date),
            "late_end_date": stamp(task.late_end_date),
            "act_start_date": stamp(task.act_start_date),
            "act_end_date": stamp(task.act_end_date),
            "target_start_date": stamp(task.target_start_date),
            "target_end_date": stamp(task.target_end_date),
        }
    return {
        "projects": sorted(xer.projects),
        "activities": activities,
        "relationships": len(xer.relationships),
    }


def dump(path):
    result = {"tables": None, "counts": None, "model": None, "read_error": None, "model_error": None}
    try:
        contents = file_reader(path)
        tables = parser(contents)
    except Exception as error:
        result["read_error"] = f"{type(error).__name__}: {error}"
        return result
    result["header"] = tables.pop("ERMHDR", [])
    result["counts"] = {name: len(rows) for name, rows in tables.items()}
    result["tables"] = {
        name: [[row.get(field) for field in fields] for row in tables.get(name, [])]
        for name, fields in TABLE_FIELDS.items()
    }
    try:
        result["model"] = model_layer(Xer(contents))
    except Exception as error:
        last = traceback.extract_tb(error.__traceback__)[-1]
        result["model_error"] = f"{type(error).__name__}: {str(error)[:120]} ({last.name})"
    return result


def main():
    corpus, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    done = 0
    for folder, _, names in sorted(os.walk(corpus)):
        for name in sorted(names):
            if not name.lower().endswith(".xer"):
                continue
            path = os.path.join(folder, name)
            relative = os.path.relpath(path, corpus)
            result = dump(path)
            result["file"] = relative
            result["fields"] = TABLE_FIELDS
            with open(os.path.join(out, relative.replace(os.sep, "__") + ".json"), "w", encoding="utf-8") as handle:
                json.dump(result, handle)
            done += 1
    print(f"dumped {done} files to {out}")


if __name__ == "__main__":
    main()

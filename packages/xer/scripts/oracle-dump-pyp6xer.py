"""Dumps what the Python `PyP6XER` package derives per activity, as a second opinion for cross-check.ts.

PyP6XER converts durations and total float to days with the hours per day of the activity's own
calendar, which the first oracle (xerparser) does not: it always divides by 8.

PyP6XER and xerparser both install a module named `xerparser`, so PyP6XER lives in a folder of
its own, given as the first argument:

    flock /tmp/odt-pip.lock .venv/bin/pip install --target packages/xer/.tmp/pyp6xer --no-deps PyP6XER
    .venv/bin/python -I packages/xer/scripts/oracle-dump-pyp6xer.py packages/xer/.tmp/pyp6xer \
        packages/xer/corpus packages/xer/.tmp/oracle

Each .xer it can read gets one `<name>.pyp6xer.json` beside the first oracle's dump.
"""

import json
import os
import sys

sys.path.insert(0, sys.argv[1])

from xerparser.reader import Reader  # noqa: E402  (the path above has to be set first)


def dump(path):
    try:
        xer = Reader(path)
    except BaseException as error:  # it calls sys.exit on files it cannot read
        return {"error": f"{type(error).__name__}: {str(error)[:120]}", "activities": None}
    activities = {}
    for task in xer.activities.activities:
        try:
            activities[str(task.task_id)] = {"duration_days": task.duration, "total_float_days": task.totalint}
        except Exception as error:
            activities[str(task.task_id)] = {"error": type(error).__name__}
    return {"error": None, "activities": activities}


def main():
    corpus, out = sys.argv[2], sys.argv[3]
    os.makedirs(out, exist_ok=True)
    read = 0
    for folder, _, names in sorted(os.walk(corpus)):
        for name in sorted(names):
            if not name.lower().endswith(".xer"):
                continue
            path = os.path.join(folder, name)
            relative = os.path.relpath(path, corpus)
            result = dump(path)
            result["file"] = relative
            read += result["error"] is None
            target = os.path.join(out, relative.replace(os.sep, "__") + ".pyp6xer.json")
            with open(target, "w", encoding="utf-8") as handle:
                json.dump(result, handle)
    print(f"PyP6XER read {read} files; dumps are in {out}")


if __name__ == "__main__":
    main()

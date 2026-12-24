"""Writes the report of a run from what run.ts, oracle.py and libreoffice.py recorded.

    .venv/bin/python -I packages/replace/scripts/corpus/report.py <label>

report.txt holds a tally by category and one line for each failing file, sorted, with nothing in
it that changes from one run of the same engine to the next: diff two reports to compare two
runs. speed.txt holds the timings, which do change.
"""

import collections
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RUNS = os.path.normpath(os.path.join(HERE, "..", "..", ".tmp", "corpus"))

KINDS = ("word", "powerpoint", "excel")
MEGABYTE = 1024 * 1024


def read_lines(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as lines:
        return [json.loads(line) for line in lines if line.strip()]


def one_line(text, limit=260):
    flat = " ".join(str(text).split())
    return flat if len(flat) <= limit else flat[: limit - 1] + "…"


def source_of(path):
    return path.split("/", 1)[0]


def write_report(folder, engine, oracle, office):
    failures = collections.defaultdict(list)
    for record in engine:
        for failure in record.get("failures", []):
            failures[record["path"]].append((failure["check"], failure["detail"]))
    for prefix, records in (("", oracle), ("libreoffice:", office)):
        for record in records:
            for problem in record.get("problems", []):
                run = problem.get("run", "")
                suffix = f"[{run}]" if run not in ("", "out") else ""
                failures[record["path"]].append((f"{prefix}{problem['check']}{suffix}", problem["detail"]))

    by_kind = collections.Counter(record.get("kind") or "not opened" for record in engine)
    rewritten = collections.Counter(record.get("kind") for record in engine if record.get("outputs", {}).get("full"))
    failing = collections.Counter(record.get("kind") or "not opened" for record in engine if record["path"] in failures)
    checked = {record["path"] for record in oracle}
    sampled = collections.Counter(record.get("kind") for record in office)
    sampled_failing = collections.Counter(record.get("kind") for record in office if any(record.get("problems", [])))

    lines = [f"files\t{len(engine)}", ""]
    lines.append("kind\tfiles\trewritten\tread back by a Python library\topened in LibreOffice (failing)\tfailing a check\tpassing every check")
    for kind in (*KINDS, "not opened"):
        independent = sum(1 for record in engine if (record.get("kind") or "not opened") == kind and record["path"] in checked)
        lines.append(
            f"{kind}\t{by_kind[kind]}\t{rewritten[kind]}\t{independent}\t{sampled[kind]} ({sampled_failing[kind]})\t{failing[kind]}\t{by_kind[kind] - failing[kind]}"
        )

    lines += ["", "why files were not opened (each is an issue the engine reported; none threw)"]
    refused = collections.Counter()
    for record in engine:
        if record.get("kind") is None and not record.get("failures"):
            refused[", ".join(sorted({issue["code"] for issue in record.get("issues", [])})) or "no issue reported"] += 1
    lines += [f"{count}\t{code}" for code, count in sorted(refused.items())]

    lines += ["", "tally by category (files)"]
    tally = collections.Counter()
    for found in failures.values():
        for check in {check for check, _ in found}:
            tally[check] += 1
    lines += [f"{count}\t{check}" for check, count in sorted(tally.items())]

    lines += ["", "failing files"]
    for path in sorted(failures):
        checks = sorted({check for check, _ in failures[path]})
        lines.append(f"{path}\t{', '.join(checks)}\t{one_line(failures[path][0][1])}")

    lines += ["", "notes: differences that are not failures (occurrences, files)"]
    notes = collections.Counter()
    note_files = collections.Counter()
    for prefix, records in (("", oracle), ("libreoffice: ", office)):
        for record in records:
            for note, count in record.get("notes", {}).items():
                notes[prefix + note] += count
                note_files[prefix + note] += 1
    lines += [f"{notes[note]}\t{note_files[note]}\t{note}" for note in sorted(notes)]

    lines += ["", "issues the engine reported (occurrences, files)"]
    issues = collections.Counter()
    issue_files = collections.Counter()
    for record in engine:
        seen = set()
        for issue in record.get("issues", []):
            name = issue["code"]
            if name == "left-unchanged":
                name += ": " + issue["message"].rsplit(" was left unchanged: ", 1)[-1]
            issues[name] += 1
            seen.add(name)
        for name in seen:
            issue_files[name] += 1
    lines += [f"{issues[name]}\t{issue_files[name]}\t{one_line(name, 200)}" for name in sorted(issues)]

    lines += ["", "text the independent readers compared"]
    for title, records in (("Python libraries", oracle), ("LibreOffice", office)):
        totals = collections.Counter()
        for record in records:
            for name in ("texts", "matches", "replaced"):
                totals[name] += record.get("text", {}).get(name, 0)
        lines.append(f"{title}\t{totals['texts']} texts\t{totals['matches']} matches expected\t{totals['replaced']} found replaced")

    lines += ["", "files by source"]
    sources = collections.Counter(source_of(record["path"]) for record in engine)
    source_failing = collections.Counter(source_of(path) for path in failures)
    lines += [f"{sources[source]}\t{source_failing[source]} failing\t{source}" for source in sorted(sources)]

    with open(os.path.join(folder, "report.txt"), "w", encoding="utf-8") as out:
        out.write("\n".join(lines) + "\n")
    return len(failures)


def rate(records, phase, clock):
    seconds = sum(record[phase][clock] for record in records) / 1000
    megabytes = sum(record["bytes"] for record in records) / MEGABYTE
    if seconds == 0:
        return "no time recorded"
    return f"{len(records) / seconds:.1f} files/s, {megabytes / seconds:.1f} MB/s"


def write_speed(folder, engine):
    timed = [record for record in engine if record.get("kind") and record.get("scan") and record.get("apply")]
    lines = ["processor time is the engine's own work; elapsed time includes whatever else the machine was doing", ""]
    for title, records in (("all", timed), *((kind, [record for record in timed if record["kind"] == kind]) for kind in KINDS)):
        megabytes = sum(record["bytes"] for record in records) / MEGABYTE
        matches = sum(record["matches"] for record in records)
        lines.append(f"{title}: {len(records)} files, {megabytes:.1f} MB, {matches} matches")
        for phase in ("scan", "apply"):
            lines.append(f"  {phase}\tprocessor: {rate(records, phase, 'cpuMs')}\telapsed: {rate(records, phase, 'wallMs')}")
    lines += ["", "largest files (MB, scan and apply in processor seconds, matches, largest part in MB)"]
    for record in sorted(timed, key=lambda entry: -entry["bytes"])[:15]:
        part = record.get("largestPart") or {"name": "", "bytes": 0}
        lines.append(
            f"{record['bytes'] / MEGABYTE:.1f}\t{record['scan']['cpuMs'] / 1000:.2f}\t{record['apply']['cpuMs'] / 1000:.2f}\t{record['matches']}\t"
            f"{part['bytes'] / MEGABYTE:.1f} {part['name']}\t{record['path']}"
        )
    lines += ["", "slowest files (scan and apply in processor seconds, MB, matches)"]
    for record in sorted(timed, key=lambda entry: -(entry["scan"]["cpuMs"] + entry["apply"]["cpuMs"]))[:15]:
        lines.append(
            f"{record['scan']['cpuMs'] / 1000:.2f}\t{record['apply']['cpuMs'] / 1000:.2f}\t{record['bytes'] / MEGABYTE:.1f}\t{record['matches']}\t{record['path']}"
        )
    with open(os.path.join(folder, "speed.txt"), "w", encoding="utf-8") as out:
        out.write("\n".join(lines) + "\n")


def main():
    folder = os.path.join(RUNS, sys.argv[1])
    engine = read_lines(os.path.join(folder, "engine.jsonl"))
    failing = write_report(folder, engine, read_lines(os.path.join(folder, "oracle.jsonl")), read_lines(os.path.join(folder, "libreoffice.jsonl")))
    write_speed(folder, engine)
    print(f"{len(engine)} files, {failing} failing; see {os.path.join(folder, 'report.txt')}")


main()

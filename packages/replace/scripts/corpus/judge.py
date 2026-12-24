"""What oracle.py and libreoffice.py share: judging the text an independent reader shows, and the
loop that takes a run's files one by one and survives a file that kills the process."""

import collections
import json
import os
import resource

from reference import compare, find_matches

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = os.path.normpath(os.path.join(HERE, "..", ".."))
CORPUS = os.path.join(PACKAGE, "corpus", "real")
RUNS = os.path.join(PACKAGE, ".tmp", "corpus")

# Examples kept for each kind of problem in one file; the rest are only counted.
MOST_EXAMPLES = 3


class Unit(collections.namedtuple("Unit", "where text kind")):
    """A text an independent reader shows: a paragraph, a cell, a note.

    `kind` says how to judge it. 'text' is compared with what the rules give. 'partial' is a
    paragraph the reader shows only part of, and 'loose' a text the reader shows in a form of its
    own: both count when they agree and are not held against the engine when they do not.
    'formula' and 'name' must not change, 'value' is not text at all, and 'table-header' and
    'table-total' are cells the engine reports and leaves alone.
    """


# The most characters Excel accepts in a cell or a note.
CELL_LIMIT = 32767

NOT_JUDGED = {
    "partial": "not judged: text the reader shows only part of",
    "loose": "not judged: text the reader shows in a form of its own",
}


def left_unchanged_places(issues):
    """Where the engine says it left text alone: the place each such issue names."""
    places = []
    for issue in issues:
        if issue.get("code") != "left-unchanged":
            continue
        head = issue["message"].rsplit(" was left unchanged: ", 1)[0]
        if '" in ' in head:
            places.append(head.split('" in ', 1)[1])
    return places


def _names_cell(place, label):
    return place == label or place.startswith((label + " ", label + ",")) or (", " + label) in place


def _within_removed(text, start, end, removed):
    """Whether [start, end) of `text` lies inside a stretch that is one of the `removed` texts."""
    for segment in removed:
        at = text.find(segment)
        while at >= 0:
            if at <= start and end <= at + len(segment):
                return True
            at = text.find(segment, at + 1)
    return False


def compare_text(kind, units_before, units_after, issues, rules, problems, notes, counts, drops_final_space=False, removed=()):
    """Compares the texts of the input, with the rules applied by reference.py, with the output's.

    A match that still stands is a problem unless it is in text the engine leaves alone by design
    and says so: a table column header, a cell the issues name, a cell that shares its stored text
    with either. Text that reads neither as before nor as the rules give is always a problem.

    `drops_final_space` is for a reader that does not show a space at the very end of a paragraph.
    `removed` holds the texts of tracked deletions and moves, which the engine passes over and a
    reader may still show in the line.
    """

    def problem(check, detail):
        if sum(1 for entry in problems if entry["check"] == check) < MOST_EXAMPLES:
            problems.append({"check": check, "run": "out", "detail": detail})
        counts[check] += 1

    if len(units_before) != len(units_after):
        problem("text-units-differ", f"{len(units_before)} texts became {len(units_after)}")
        return
    places = left_unchanged_places(issues)
    prefix = "the formula results of "
    formula_sheets = {place[len(prefix) :] for place in places if place.startswith(prefix)}
    # A string that heads a table column stays as it is in every cell that shares it.
    fixed_texts = {unit.text for unit in units_before if unit.kind in ("table-header", "table-total")}
    reported_texts = {
        unit.text for unit in units_before if unit.kind == "text" and any(_names_cell(place, unit.where) for place in places)
    }

    for before, after in zip(units_before, units_after):
        if before.kind == "value":
            continue
        counts["texts"] += 1
        if before.kind in ("formula", "name"):
            if before.text != after.text:
                problem(f"{before.kind}-changed", f"{before.where}: {before.text[:80]!r} became {after.text[:80]!r}")
            continue
        if kind == "excel" and len(after.text) > CELL_LIMIT >= len(before.text):
            problem("cell-over-limit", f"{before.where}: {len(before.text)} characters became {len(after.text)}")
        matches = find_matches(rules, before.text)
        if not matches and before.text == after.text:
            continue
        replaced, unreplaced, divergence = compare(before.text, after.text, matches)
        if divergence is not None and drops_final_space:
            again = compare(before.text, after.text + " ", matches)
            if again[2] is None:
                replaced, unreplaced, divergence = again
                notes["a space at the end of a paragraph that the reader does not show"] += 1
        counts["matches"] += len(matches)
        counts["replaced"] += replaced
        if before.kind in NOT_JUDGED:
            if divergence is not None or unreplaced:
                notes[NOT_JUDGED[before.kind]] += 1
            continue
        if divergence is not None:
            if any(segment in before.text for segment in removed):
                notes["not judged: a paragraph with tracked deletions the reader shows in the line"] += 1
            else:
                problem("text-differs", f"{before.where}: {divergence['before']!r} became {divergence['after']!r}")
            continue
        standing = [match for match in unreplaced if not _within_removed(before.text, match[0], match[1], removed)]
        if len(standing) < len(unreplaced):
            notes["left unchanged: text of a tracked deletion or move"] += len(unreplaced) - len(standing)
        if not standing:
            continue
        if before.kind in ("table-header", "table-total"):
            notes[f"left unchanged: {before.kind}"] += len(standing)
        elif kind == "excel" and before.text in fixed_texts:
            notes["left unchanged: shares its text with a table header"] += len(standing)
        elif kind == "excel" and before.text in reported_texts:
            notes["left unchanged: reported by the engine"] += len(standing)
        elif kind == "excel" and not before.where.endswith(" note") and before.where.rsplit("!", 1)[0] in formula_sheets:
            # The reader shows a formula as a formula, so this cell is typed as a formula's text and has none.
            problem("text-cell-taken-for-formula-result", f"{before.where}: {before.text[:80]!r}")
        else:
            start, end, rule, _ = standing[0]
            context = before.text[max(0, start - 30) : end + 30]
            problem("missed-match", f"{before.where}: rule {rule} {before.text[start:end]!r} in {context!r}")


def run_over(label, name, wanted, check):
    """Calls check(record, run_folder) for each engine record `wanted` accepts and appends what it
    returns to <name>.jsonl. Files already there are skipped, so a run that stopped carries on;
    the file the last attempt died on is recorded as such and skipped too."""
    run_folder = os.path.join(RUNS, label)
    results = os.path.join(run_folder, f"{name}.jsonl")
    marker = os.path.join(run_folder, f"{name}.current")
    # A reader that runs away on a hostile file must fail, not take the machine's memory with it.
    resource.setrlimit(resource.RLIMIT_AS, (6 * 1024**3, 6 * 1024**3))

    def failed(record, check_name, detail):
        return {"path": record["path"], "key": record["key"], "problems": [{"check": check_name, "run": "", "detail": detail}], "notes": {}, "text": {}}

    done = set()
    if os.path.exists(results):
        with open(results, encoding="utf-8") as lines:
            done = {json.loads(line)["key"] for line in lines if line.strip()}
    with open(os.path.join(run_folder, "engine.jsonl"), encoding="utf-8") as lines:
        records = [json.loads(line) for line in lines if line.strip()]
    with open(results, "a", encoding="utf-8") as out:
        if os.path.exists(marker):
            with open(marker, encoding="utf-8") as last:
                key, path = last.read().split("\t", 1)
            if key not in done:
                out.write(json.dumps(failed({"path": path, "key": key}, f"{name}-died", "")) + "\n")
                done.add(key)
        for record in wanted(records):
            if record["key"] in done:
                continue
            with open(marker, "w", encoding="utf-8") as current:
                current.write(f"{record['key']}\t{record['path']}")
            try:
                result = check(record, run_folder)
            except Exception as error:  # noqa: BLE001 - recorded against the file, and the run goes on
                result = failed(record, f"{name}-error", repr(error)[:300])
            out.write(json.dumps(result) + "\n")
            out.flush()
    if os.path.exists(marker):
        os.remove(marker)

"""Opens a sample of a run's files in LibreOffice and compares the text it shows.

    .venv/bin/python -I packages/replace/scripts/corpus/libreoffice.py <label> [word] [powerpoint] [excel] [@file listing paths]

The three numbers say how many files of each kind to sample; 150 of each when they are left out.
With "@list.txt" the sample is drawn from the paths that file lists.

LibreOffice converts the input and the full output of each sampled file to flat OpenDocument
XML, which holds what the application would show: the body, headers and footers, notes, comments,
text boxes, every sheet's cells. The rules are applied to the input's text with reference.py and
the result is compared with the output's text. A file that LibreOffice opens before the engine
touched it and not after is reported as broken.

What LibreOffice shows and the file does not store as text is kept out of the comparison:

  * a field it works out for itself (a page number, a date, a cross-reference), a picture and a
    note mark each count as a gap no match crosses;
  * formula cells, which it recalculates, numbers, and the copy of another workbook's cells that
    an external link keeps;
  * the data table it builds behind a chart, whose labels are partly its own;
  * tracked deletions and the old places of moved text, which the engine passes over by design
    and LibreOffice sometimes still shows in the line;
  * a space at the very end of a paragraph, which it drops in some places (a floating table, an
    index) whoever wrote it.

One LibreOffice runs at a time, with a profile of its own. The sample is the same for the same
run: the files in the order of their keys, the first so many of each kind.
"""

import collections
import contextlib
import os
import re
import shutil
import signal
import subprocess
import sys
import zipfile

# Isolated mode leaves the script's folder off the path.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from lxml import etree  # noqa: E402

from judge import CORPUS, RUNS, Unit, compare_text, run_over  # noqa: E402
from reference import BOUNDARY, apply_matches, compile_rules, find_matches, load_rule_sets  # noqa: E402

OFFICE = "{urn:oasis:names:tc:opendocument:xmlns:office:1.0}"
TEXT = "{urn:oasis:names:tc:opendocument:xmlns:text:1.0}"
TABLE = "{urn:oasis:names:tc:opendocument:xmlns:table:1.0}"
PRESENTATION = "{urn:oasis:names:tc:opendocument:xmlns:presentation:1.0}"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

FLAT_FORMAT = {"word": "fodt", "powerpoint": "fodp", "excel": "fods"}

# Larger files are left to the other checks: flat XML carries every picture as base64.
LARGEST_SAMPLED = 4 * 1024 * 1024
FILES_AT_ONCE = 6

# Inline elements whose content is the paragraph's own text.
TRANSPARENT = {TEXT + name for name in ("span", "a", "meta", "ruby", "ruby-base")}
# Inline elements that show nothing in the line: marks, anchors, the reading above ruby text.
SILENT = {
    TEXT + name
    for name in (
        "soft-page-break",
        "bookmark",
        "bookmark-start",
        "bookmark-end",
        "reference-mark",
        "reference-mark-start",
        "reference-mark-end",
        "change",
        "change-start",
        "change-end",
        "toc-mark",
        "toc-mark-start",
        "toc-mark-end",
        "alphabetical-index-mark",
        "alphabetical-index-mark-start",
        "alphabetical-index-mark-end",
        "user-index-mark",
        "user-index-mark-start",
        "user-index-mark-end",
        "ruby-text",
    )
} | {OFFICE + "annotation", OFFICE + "annotation-end"}

# Ancestors worth naming when a text is reported.
PLACES = ("header", "footer", "note", "annotation", "table-cell", "text-box", "custom-shape", "notes", "master-page", "page", "index-body")

# The characters a deleted run can hold besides its text.
REMOVED_CHARACTERS = {W + "tab": "\t", W + "br": "\n", W + "cr": "\n", W + "noBreakHyphen": "-"}

RULES = compile_rules(load_rule_sets()["main"])
PROFILE = f"/tmp/odt-lo-replace-{os.getpid()}"


def inline_text(element):
    parts = [element.text or ""]
    for child in element:
        tag = child.tag
        if tag == TEXT + "s":
            parts.append(" " * int(child.get(TEXT + "c", "1")))
        elif tag == TEXT + "tab":
            parts.append("\t")
        elif tag == TEXT + "line-break":
            parts.append("\n")
        elif tag in TRANSPARENT:
            parts.append(inline_text(child))
        elif isinstance(tag, str) and tag not in SILENT:
            # A field, a note mark or a drawing: something the line shows that is not its stored text.
            parts.append(BOUNDARY)
        parts.append(child.tail or "")
    return "".join(parts)


def place_of(paragraph):
    """Where a paragraph is, as a few words, and whether it is in the data table behind a chart.
    None for a paragraph that is no longer in the document: the record of a tracked change."""
    names = []
    in_chart = False
    for ancestor in paragraph.iterancestors():
        name = etree.QName(ancestor).localname
        if name == "tracked-changes":
            return None
        if name == "chart":
            in_chart = True
        if name in PLACES and name not in names:
            names.append(name)
    return " in ".join(names) or "body", in_chart


def column_letters(column):
    letters = ""
    while column > 0:
        column, remainder = divmod(column - 1, 26)
        letters = chr(65 + remainder) + letters
    return letters


def column_number(letters):
    number = 0
    for letter in letters:
        number = number * 26 + ord(letter) - 64
    return number


ADDRESS = re.compile(r"^\$?(?:'((?:[^']|'')+)'|([^.$']+))\.\$?([A-Z]+)\$?([0-9]+):(?:\$?(?:'(?:[^']|'')+'|[^.$']+))?\.\$?([A-Z]+)\$?([0-9]+)$")


def header_cells(root):
    """The cells LibreOffice takes for column headers: the first row of each database range, which is what an Excel table becomes."""
    cells = set()
    for area in root.iter(TABLE + "database-range"):
        if area.get(TABLE + "contains-header", "true") != "true":
            continue
        found = ADDRESS.match(area.get(TABLE + "target-range-address", ""))
        if found is None:
            continue
        sheet = (found.group(1) or found.group(2)).replace("''", "'")
        first, last = column_number(found.group(3)), column_number(found.group(5))
        for column in range(first, min(last, first + 20000) + 1):
            cells.add(f"{sheet}!{column_letters(column)}{found.group(4)}")
    return cells


def sheet_units(table, headers, units):
    name = table.get(TABLE + "name", "")
    row_number = 0

    def rows(parent):
        nonlocal row_number
        for child in parent:
            if child.tag == TABLE + "table-row":
                column = 0
                for cell in child:
                    if cell.tag not in (TABLE + "table-cell", TABLE + "covered-table-cell"):
                        continue
                    column += 1
                    lines = [inline_text(line) for line in cell if line.tag == TEXT + "p"]
                    if cell.tag == TABLE + "table-cell" and lines:
                        label = f"{name}!{column_letters(column)}{row_number + 1}"
                        if cell.get(TABLE + "formula") is not None or cell.get(OFFICE + "value-type") != "string":
                            kind = "value"
                        else:
                            kind = "table-header" if label in headers else "text"
                        units.append(Unit(label, "\n".join(lines), kind))
                    column += int(cell.get(TABLE + "number-columns-repeated", "1")) - 1
                row_number += int(child.get(TABLE + "number-rows-repeated", "1"))
            elif child.tag in (TABLE + "table-header-rows", TABLE + "table-rows", TABLE + "table-row-group"):
                rows(child)

    rows(table)


def flat_units(path, kind):
    root = etree.parse(path, etree.XMLParser(huge_tree=True, resolve_entities=False)).getroot()
    units = []
    if kind == "excel":
        headers = header_cells(root)
        for sheet in root.iterfind(f"{OFFICE}body/{OFFICE}spreadsheet/{TABLE}table"):
            # A sheet with a source is LibreOffice's copy of the cells an external link refers to.
            if sheet.find(TABLE + "table-source") is None:
                sheet_units(sheet, headers, units)
    if kind == "powerpoint":
        # What a slide's footer, header and fixed date placeholders show is declared once, up front.
        for name in ("footer-decl", "header-decl", "date-time-decl"):
            for declared in root.iter(PRESENTATION + name):
                units.append(Unit(name, declared.text or "", "text"))
    for paragraph in root.iter(TEXT + "p", TEXT + "h"):
        cell = paragraph.getparent() if paragraph.getparent().tag == TABLE + "table-cell" else None
        # A sheet's cells are taken above, with their addresses. Elsewhere a cell that holds a
        # number shows it as text, which the file does not store.
        if cell is not None and (kind == "excel" or cell.get(OFFICE + "value-type", "string") != "string"):
            continue
        place = place_of(paragraph)
        if place is None:
            continue
        where, in_chart = place
        # The table behind a chart mixes the labels the file caches with names LibreOffice makes up.
        units.append(Unit(where, inline_text(paragraph), "loose" if in_chart and cell is not None else "text"))
    return units


def line_up(units_before, units_after):
    """LibreOffice writes a workbook's page styles, with their headers and footers, in an order
    that follows their content. Cells stay in place; the other texts are put in the order of
    what they should read, so that each header meets its own."""

    def split(units):
        return [unit for unit in units if "!" in unit.where], [unit for unit in units if "!" not in unit.where]

    cells_before, rest_before = split(units_before)
    cells_after, rest_after = split(units_after)
    rest_before.sort(key=lambda unit: (unit.where, apply_matches(unit.text, find_matches(RULES, unit.text))))
    rest_after.sort(key=lambda unit: (unit.where, unit.text))
    return cells_before + rest_before, cells_after + rest_after


def removed_texts(path):
    """The text of each tracked deletion and each old place of moved text in a Word file. The
    engine passes over both: they are no longer in the document."""
    segments = []
    parser = etree.XMLParser(huge_tree=True, resolve_entities=False)
    with zipfile.ZipFile(path) as archive:
        for info in archive.infolist():
            if not info.filename.lower().endswith(".xml"):
                continue
            try:
                data = archive.read(info)
                if b"delText" not in data and b"moveFrom" not in data:
                    continue
                root = etree.fromstring(data, parser)
            except Exception:  # noqa: BLE001 - a part that does not read holds nothing to excuse
                continue
            for paragraph in root.iter(W + "p"):
                gone = []
                for node in paragraph.iter(W + "t", W + "delText", *REMOVED_CHARACTERS):
                    removed = node.tag == W + "delText"
                    own = True
                    for ancestor in node.iterancestors():
                        if ancestor is paragraph:
                            break
                        if ancestor.tag in (W + "del", W + "moveFrom"):
                            removed = True
                        elif ancestor.tag in (W + "p", W + "tabs"):
                            # A text box's own paragraph, or a tab stop in the paragraph's settings.
                            own = False
                            break
                    if not own:
                        continue
                    if removed:
                        gone.append(REMOVED_CHARACTERS.get(node.tag) or node.text or "")
                    elif gone:
                        segments.append("".join(gone))
                        gone = []
                if gone:
                    segments.append("".join(gone))
    return [segment for segment in segments if segment.strip()]


def convert(paths, target, folder, seconds):
    """Converts files with one LibreOffice. The caller looks for the results: a file it could not read leaves none."""
    command = [
        "soffice",
        f"-env:UserInstallation=file://{PROFILE}",
        "--headless",
        "--norestore",
        "--nolockcheck",
        "--convert-to",
        target,
        "--outdir",
        folder,
        *paths,
    ]
    process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        process.wait(timeout=seconds)
    except subprocess.TimeoutExpired:
        pass
    # The launcher starts soffice.bin, which outlives it when the wait ran out; the whole group goes.
    with contextlib.suppress(ProcessLookupError):
        os.killpg(process.pid, signal.SIGKILL)
    process.wait()


class Converter:
    """Converts the sampled files a few at a time, so that LibreOffice starts once for several."""

    def __init__(self, run_folder, sample):
        self.run_folder = run_folder
        self.folder = os.path.join(run_folder, "flat")
        self.sample = sample
        self.ready = set()
        os.makedirs(self.folder, exist_ok=True)

    def sources(self, record):
        extension = os.path.splitext(record["path"])[1].lower()
        return {
            "a": (os.path.join(CORPUS, record["path"]), extension),
            "b": (os.path.join(self.run_folder, "out", record["key"] + extension), extension),
        }

    def flat(self, record, side):
        return os.path.join(self.folder, f"{record['key']}-{side}.{FLAT_FORMAT[record['kind']]}")

    def link(self, record, side):
        source, extension = self.sources(record)[side]
        link = os.path.join(self.folder, f"{record['key']}-{side}{extension}")
        if os.path.lexists(link):
            os.remove(link)
        os.symlink(source, link)
        return link

    def prepare(self, record):
        """Makes the flat files of `record`, wherever LibreOffice can read the file."""
        target = FLAT_FORMAT[record["kind"]]
        if record["key"] not in self.ready:
            at = self.sample.index(record)
            batch = [other for other in self.sample[at : at + FILES_AT_ONCE] if other["kind"] == record["kind"]]
            links = [self.link(other, side) for other in batch for side in ("a", "b")]
            convert(links, target, self.folder, 120 + 60 * len(links))
            self.ready.update(other["key"] for other in batch)
        # One file that hangs or crashes LibreOffice takes its neighbours' results with it: each side again, alone.
        for side in ("a", "b"):
            if not os.path.exists(self.flat(record, side)):
                convert([self.link(record, side)], target, self.folder, 300)

    def discard(self, record):
        for side in ("a", "b"):
            for path in (self.flat(record, side), os.path.join(self.folder, f"{record['key']}-{side}{self.sources(record)[side][1]}")):
                if os.path.lexists(path):
                    os.remove(path)


def main():
    label = sys.argv[1]
    numbers = [int(argument) for argument in sys.argv[2:] if not argument.startswith("@")] + [150, 150, 150]
    per_kind = dict(zip(("word", "powerpoint", "excel"), numbers))
    listed = None
    for argument in sys.argv[2:]:
        if argument.startswith("@"):
            with open(argument[1:], encoding="utf-8") as lines:
                listed = set(lines.read().split("\n"))
    state = {}

    def sample(records):
        taken = collections.Counter()
        chosen = []
        for record in sorted(records, key=lambda entry: entry["key"]):
            kind = record.get("kind")
            if kind not in FLAT_FORMAT or not record.get("outputs", {}).get("full") or record["bytes"] > LARGEST_SAMPLED:
                continue
            if listed is not None and record["path"] not in listed:
                continue
            if taken[kind] < per_kind[kind]:
                taken[kind] += 1
                chosen.append(record)
        # Kind by kind, so that the files LibreOffice converts in one go are neighbours.
        chosen.sort(key=lambda entry: entry["kind"])
        state["converter"] = Converter(os.path.join(RUNS, label), chosen)
        return chosen

    def check(record, _run_folder):
        converter = state["converter"]
        kind = record["kind"]
        problems = []
        notes = collections.Counter()
        counts = collections.Counter()
        converter.prepare(record)
        try:
            before, after = converter.flat(record, "a"), converter.flat(record, "b")
            if not os.path.exists(before):
                notes["LibreOffice cannot read the input"] += 1
            elif not os.path.exists(after):
                problems.append({"check": "output-does-not-open", "run": "out", "detail": "LibreOffice reads the input and not the output"})
            else:
                units_before, units_after = flat_units(before, kind), flat_units(after, kind)
                if kind == "excel" and len(units_before) == len(units_after):
                    units_before, units_after = line_up(units_before, units_after)
                removed = removed_texts(os.path.join(CORPUS, record["path"])) if kind == "word" else ()
                compare_text(kind, units_before, units_after, record["issues"], RULES, problems, notes, counts, True, removed)
        finally:
            converter.discard(record)
        return {"path": record["path"], "key": record["key"], "kind": kind, "problems": problems, "notes": notes, "text": counts}

    try:
        run_over(label, "libreoffice", sample, check)
    finally:
        shutil.rmtree(PROFILE, ignore_errors=True)


main()

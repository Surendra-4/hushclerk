"""Checks the outputs of a run with tools that share no code with the engine.

    .venv/bin/python -I packages/replace/scripts/corpus/oracle.py <label> [@file listing paths | text of paths to leave out]

For each file of the run's engine.jsonl that the engine rewrote, and for each of its three
outputs (out: every match applied, half: half of them, alt: the alternate rules):

  * the archive holds the same entries in the same order, the parts the engine reports a match in
    differ from the input's and every other part is the same byte for byte;
  * XML parts are well formed, says xmllint: every one of the full output, the changed ones of the
    other two;
  * no text of a changed part gained a space at its edge without xml:space="preserve";
  * the file opens in python-docx, python-pptx or openpyxl when the input does.

For the full output it also reads the text of both files through that library, applies the rules
to the input's text with reference.py and compares the result with the output's text.

One line for each file is appended to oracle.jsonl; a run that stopped carries on where it was.
With "@sample.txt" only the paths that file lists are checked. Any other second argument leaves
out the files whose path holds it: a folder another sweep already covered.
"""

import collections
import contextlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import warnings
import zipfile

# Isolated mode leaves the script's folder off the path.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import docx  # noqa: E402
import openpyxl  # noqa: E402
import pptx  # noqa: E402
from docx.opc.constants import RELATIONSHIP_TYPE as WORD_RELATIONSHIP  # noqa: E402
from docx.oxml.parser import parse_xml  # noqa: E402
from lxml import etree  # noqa: E402
from openpyxl.utils.cell import range_boundaries  # noqa: E402
from pptx.shapes.group import GroupShape  # noqa: E402

from judge import CORPUS, Unit, compare_text, run_over  # noqa: E402
from reference import BOUNDARY, compile_rules, load_rule_sets  # noqa: E402

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"

# The elements whose text loses the white space at its edges unless xml:space="preserve" is in force.
SPACED_TEXT = tuple(
    "{" + namespace + "}t"
    for namespace in (
        "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
        "http://purl.oclc.org/ooxml/wordprocessingml/main",
        "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
        "http://purl.oclc.org/ooxml/spreadsheetml/main",
    )
)

# Seconds a library may take to read one file, and the inflated size past which it is not asked to.
READER_SECONDS = 90
READER_BYTES = 60 * 1024 * 1024
# A file that takes longer than this to read is read back once, as the full output, and not three times.
SLOW_SECONDS = 12
# Parts larger than this are not parsed a second time for the white-space check.
LARGEST_PARSED = 30 * 1024 * 1024

# Parts the engine rewrites in step with another part and does not list: the labels a chart
# caches, the drawing Office keeps of a SmartArt graphic.
FOLLOWER_PART = re.compile(r"/(charts/chart[^/]*|charts/chartEx[^/]*|diagrams/drawing[^/]*)\.xml$", re.IGNORECASE)
# Parts that hold the values content controls are bound to. Such a value changes in step with the
# control that shows it, and the match is listed once, at the control.
STORED_VALUES = re.compile(r"^(docProps/(core|app|custom)\.xml|customXml/item[^/]*\.xml)$", re.IGNORECASE)

WORD_STORIES = {
    WORD_RELATIONSHIP.HEADER: "header",
    WORD_RELATIONSHIP.FOOTER: "footer",
    WORD_RELATIONSHIP.FOOTNOTES: "footnotes",
    WORD_RELATIONSHIP.ENDNOTES: "endnotes",
    WORD_RELATIONSHIP.COMMENTS: "comments",
}

# What a run can hold that the line shows as an object or a mark of its own. python-docx passes
# over these; no phrase runs across one.
RUN_OBJECTS = {
    W + name
    for name in (
        "drawing",
        "pict",
        "object",
        "sym",
        "footnoteReference",
        "endnoteReference",
        "footnoteRef",
        "endnoteRef",
        "separator",
        "continuationSeparator",
        "pgNum",
        "dayShort",
        "monthShort",
        "yearShort",
        "dayLong",
        "monthLong",
        "yearLong",
        "contentPart",
    )
} | {MC + "AlternateContent"}

# A character a spreadsheet string writes as _xHHHH_, or the start of such a code: openpyxl decodes
# these codes in a way of its own.
CODED = re.compile(r"_x|[\x00-\x08\x0b\x0c\x0e-\x1f]")

RULES = compile_rules(load_rule_sets()["main"])


@contextlib.contextmanager
def time_limit(seconds):
    def expire(_signal, _frame):
        raise TimeoutError(f"no result in {seconds} s")

    previous = signal.signal(signal.SIGALRM, expire)
    signal.alarm(seconds)
    try:
        yield
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, previous)


def nearest_paragraph(element):
    parent = element.getparent()
    while parent is not None and parent.tag != W + "p":
        parent = parent.getparent()
    return parent


def paragraph_text(paragraph):
    """The paragraph's text, run by run as python-docx reads it, with a boundary for each run that
    holds an object and for each equation. Returns the text and whether it is the whole of it: a
    run that holds text and an object does not say which comes first."""
    parts = []
    whole = True
    for child in paragraph:
        if child.tag == W + "r":
            runs = [child]
        elif child.tag == W + "hyperlink":
            runs = child.xpath("./w:r")
        elif child.tag in (M + "oMath", M + "oMathPara"):
            parts.append(BOUNDARY)
            continue
        else:
            continue
        for run in runs:
            text = run.text
            cut = any(
                element.tag in RUN_OBJECTS or (element.tag == W + "br" and element.get(W + "type") in ("page", "column"))
                for element in run
            )
            whole = whole and not (cut and text)
            parts.append(BOUNDARY if cut else text)
    return "".join(parts), whole


def word_units(path):
    document = docx.Document(path)
    units = []

    def add(root, where):
        for paragraph in root.iter(W + "p"):
            # python-docx reads the runs and hyperlinks directly inside a paragraph. Text in a
            # tracked insertion, a content control or a smart tag is not in what it returns.
            read = len(paragraph.xpath("./w:r/w:t | ./w:hyperlink/w:r/w:t"))
            stored = 0
            for text in paragraph.iter(W + "t"):
                if nearest_paragraph(text) is paragraph and not text.xpath("ancestor::w:del | ancestor::w:moveFrom"):
                    stored += 1
            text, whole = paragraph_text(paragraph)
            # A text element that holds another element is not valid, and each reader makes its own sense of it.
            valid = not any(len(element) for element in paragraph.iter(W + "t"))
            units.append(Unit(where, text, "text" if whole and valid and read == stored else "partial"))

    add(document.element.body, "body")
    for relationship in document.part.rels.values():
        where = WORD_STORIES.get(relationship.reltype)
        if where is None or relationship.is_external:
            continue
        part = relationship.target_part
        root = getattr(part, "element", None)
        add(parse_xml(part.blob) if root is None else root, where)
    return units


def powerpoint_units(path):
    presentation = pptx.Presentation(path)
    units = []

    def frame(text_frame, where):
        for paragraph in text_frame.paragraphs:
            element = paragraph._p
            read = len(element.xpath("./a:r/a:t | ./a:fld/a:t"))
            stored = sum(1 for _ in element.iter(A + "t"))
            # python-pptx writes a line break as a vertical tab.
            units.append(Unit(where, paragraph.text.replace("\v", "\n"), "text" if read == stored else "partial"))

    def shapes(collection, where):
        for shape in collection:
            if isinstance(shape, GroupShape):
                shapes(shape.shapes, where)
                continue
            if shape.has_text_frame:
                frame(shape.text_frame, where)
            if getattr(shape, "has_table", False):
                for row in shape.table.rows:
                    for cell in row.cells:
                        frame(cell.text_frame, where)

    for number, slide in enumerate(presentation.slides, 1):
        shapes(slide.shapes, f"slide {number}")
        if slide.has_notes_slide:
            shapes(slide.notes_slide.shapes, f"slide {number} notes")
    for master in presentation.slide_masters:
        shapes(master.shapes, "master")
        for layout in master.slide_layouts:
            shapes(layout.shapes, "layout")
    return units


def formula_text(value):
    """A formula as text: openpyxl gives an array formula or a data table as an object."""
    if isinstance(value, str):
        return value
    return json.dumps({name: str(item) for name, item in sorted(vars(value).items())})


def excel_units(path):
    workbook = openpyxl.load_workbook(path)
    units = []
    for sheet in workbook.worksheets:
        units.append(Unit("sheet name", sheet.title, "name"))
        roles = {}
        for table in sheet.tables.values():
            try:
                left, top, right, bottom = range_boundaries(table.ref)
            except (TypeError, ValueError):
                continue
            headers = 1 if table.headerRowCount is None else table.headerRowCount
            totals = table.totalsRowCount or 0
            for column in range(left, right + 1):
                for row in range(top, top + headers):
                    roles[(row, column)] = "table-header"
                for row in range(bottom - totals + 1, bottom + 1):
                    roles[(row, column)] = "table-total"
        # An array formula or a data table is written in one cell and fills a block. The other cells
        # of the block hold its results with no formula of their own, typed as a formula's text by
        # Excel and as ordinary text by some other producers: either way they are not judged.
        filled = []
        for cell in sheet._cells.values():
            block = getattr(cell.value, "ref", None)
            if block:
                with contextlib.suppress(TypeError, ValueError):
                    filled.append(range_boundaries(block))
        # The cells that exist. Walking rows would visit every empty cell of a sparse sheet.
        for (row, column), cell in sorted(sheet._cells.items()):
            label = f"{sheet.title}!{cell.coordinate}"
            value = cell.value
            if cell.data_type == "f":
                units.append(Unit(label, formula_text(value), "formula"))
            elif cell.data_type == "s" and isinstance(value, str):
                link = getattr(cell, "hyperlink", None)
                if any(left <= column <= right and top <= row <= bottom for left, top, right, bottom in filled):
                    kind = "value"
                elif link is not None and value in (link.location, link.target):
                    # openpyxl shows an empty cell that carries a link as holding the link's address.
                    kind = "loose"
                else:
                    kind = roles.get((row, column), "text")
                units.append(Unit(label, value, kind))
            comment = getattr(cell, "comment", None)
            if comment is not None:
                units.append(Unit(f"{label} note", comment.text or "", "text"))
    return units


READERS = {"word": ("python-docx", word_units), "powerpoint": ("python-pptx", powerpoint_units), "excel": ("openpyxl", excel_units)}


def read_units(kind, path):
    """The units of a file, or the exception that reading it raised."""
    try:
        with zipfile.ZipFile(path) as archive:
            if sum(info.file_size for info in archive.infolist()) > READER_BYTES:
                return ValueError("too large to read here")
        with time_limit(READER_SECONDS), warnings.catch_warnings():
            warnings.simplefilter("ignore")
            return READERS[kind][1](path)
    except Exception as error:  # noqa: BLE001 - whatever a library raises on a file it cannot read
        return error


def xml_test(archive):
    """A function that says whether a part of the archive is XML, by its name or its content type."""
    defaults, overrides = {}, {}
    try:
        for element in etree.fromstring(archive.read("[Content_Types].xml")):
            if element.tag.endswith("}Default"):
                defaults[element.get("Extension", "").lower()] = element.get("ContentType", "")
            elif element.tag.endswith("}Override"):
                overrides[element.get("PartName", "").lstrip("/").lower()] = element.get("ContentType", "")
    except (KeyError, etree.XMLSyntaxError, zipfile.BadZipFile):
        pass

    def is_xml(name):
        low = name.lower()
        if low.endswith((".xml", ".rels")):
            return True
        return (overrides.get(low) or defaults.get(low.rsplit(".", 1)[-1], "")).endswith("xml")

    return is_xml


def read_entry(archive, info):
    try:
        return archive.read(info)
    except Exception as error:  # noqa: BLE001 - a bad checksum, an unknown method, an encrypted entry
        return error


def lint(parts, scratch):
    """Runs xmllint over (name, bytes) pairs; returns the first error of each part that has one."""
    errors = {}
    paths = {}
    for number, (name, data) in enumerate(parts):
        path = os.path.join(scratch, f"{number:05d}.xml")
        with open(path, "wb") as target:
            target.write(data)
        paths[path] = name
    names = list(paths)
    for start in range(0, len(names), 300):
        done = subprocess.run(
            ["xmllint", "--noout", "--huge", "--nonet", *names[start : start + 300]],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=900,
            check=False,
        )
        for line in done.stderr.splitlines():
            found = re.match(r"^(.*?\.xml):\d+: (.* error : .*)$", line)
            # An undeclared prefix is a namespace error; the document is still well formed.
            if found and found.group(1) in paths and not found.group(2).startswith("namespace"):
                errors.setdefault(paths[found.group(1)], found.group(2))
    for path in paths:
        os.remove(path)
    return errors


def unpreserved_edges(data):
    """How many texts of a part have white space at an edge that a reader would drop: xml:space="preserve"
    is neither on the element nor inherited. None for a part that does not parse."""
    try:
        root = etree.fromstring(data, etree.XMLParser(huge_tree=True, resolve_entities=False))
    except etree.XMLSyntaxError:
        return None
    count = 0
    for element in root.iter(*SPACED_TEXT):
        text = element.text or ""
        if text[:1] not in (" ", "\t", "\r", "\n") and text[-1:] not in (" ", "\t", "\r", "\n"):
            continue
        holder = element
        while holder is not None and holder.get(XML_SPACE) is None:
            holder = holder.getparent()
        if holder is None or holder.get(XML_SPACE) != "preserve":
            count += 1
    return count


def only_recalculation_differs(old, new):
    """Whether these are two states of a workbook part that differ in nothing but the request to
    recalculate when opened, which the engine adds to a workbook it changed."""
    try:
        roots = [etree.fromstring(data) for data in (old, new)]
    except etree.XMLSyntaxError:
        return False
    if any(etree.QName(root).localname != "workbook" or "spreadsheetml" not in root.tag for root in roots):
        return False
    for root in roots:
        for settings in list(root.iter("{*}calcPr")):
            settings.attrib.pop("fullCalcOnLoad", None)
            if not settings.attrib and len(settings) == 0:
                settings.getparent().remove(settings)
    return etree.tostring(roots[0], method="c14n") == etree.tostring(roots[1], method="c14n")


def check_structure(run, source, output, listed, lint_all, scratch, problems, notes):
    """Compares the archives entry by entry. False when the input names its entries in a way that
    readers disagree about, so that what a library reads from it says nothing about the engine."""

    def problem(check, detail):
        problems.append({"check": check, "run": run, "detail": detail})

    try:
        after = zipfile.ZipFile(output)
    except Exception as error:  # noqa: BLE001
        problem("output-not-an-archive", repr(error))
        return True
    with zipfile.ZipFile(source) as before, after:
        # The names as the entries' headers give them, which is what the engine and Office go by. An
        # Info-ZIP "Unicode Path" extra field can give an entry another name, and Python follows it.
        names_before = [info.orig_filename for info in before.infolist()]
        names_after = [info.orig_filename for info in after.infolist()]
        agreed = all(info.filename == info.orig_filename for info in before.infolist())
        if not agreed:
            notes["entry names overridden by Unicode Path extra fields"] += 1
        if names_before != names_after:
            problem("entries-differ", f"{len(names_before)} entries became {len(names_after)}, or changed order")
            return agreed
        is_xml = xml_test(after)
        differing = []
        to_lint = []
        same = {}
        old_bytes = {}
        for info_before, info_after in zip(before.infolist(), after.infolist()):
            if info_after.is_dir():
                continue
            name = info_after.orig_filename
            old = read_entry(before, info_before)
            new = read_entry(after, info_after)
            if isinstance(new, Exception):
                # An entry that was already unreadable is carried over as it is.
                if isinstance(old, Exception):
                    notes["input entry unreadable"] += 1
                else:
                    problem("output-entry-unreadable", f"{name}: {new!r}")
                continue
            if isinstance(old, Exception):
                notes["input entry unreadable"] += 1
                continue
            same[name] = old == new
            if info_before.compress_type != info_after.compress_type or info_before.date_time != info_after.date_time:
                notes["entry method or time changed"] += 1
            if is_xml(name) and (lint_all or not same[name]):
                to_lint.append((name, new))
            if same[name]:
                continue
            differing.append(name)
            old_bytes[name] = (old, new)
        expected = set(listed)
        for name in differing:
            if name in expected:
                continue
            old, new = old_bytes[name]
            if FOLLOWER_PART.search("/" + name):
                notes["cached copy rewritten in step"] += 1
            elif STORED_VALUES.match(name) and any(b"dataBinding" in pair[0] for pair in old_bytes.values()):
                notes["stored value rewritten in step with the control bound to it"] += 1
            elif only_recalculation_differs(old, new):
                notes["workbook asked to recalculate when opened"] += 1
            else:
                problem("unlisted-part-changed", name)
        for name in sorted(expected - set(differing)):
            problem("listed-part-unchanged", name)
        failed = lint(to_lint, scratch)
        # A changed part that was not well formed to begin with is the input's fault, not the engine's.
        already = lint([(name, old_bytes[name][0]) for name in failed if name in old_bytes], scratch)
        for name, error in failed.items():
            if same.get(name):
                notes["input part not well formed"] += 1
            elif name in already:
                notes["input part not well formed, and rewritten as it was"] += 1
            else:
                problem("not-well-formed", f"{name}: {error}")
        for name in differing:
            old, new = old_bytes[name]
            if name in failed or not is_xml(name) or len(new) > LARGEST_PARSED:
                continue
            was, now = unpreserved_edges(old), unpreserved_edges(new)
            if was is not None and now is not None and now > was:
                problem("edge-space-not-preserved", f"{name}: {now - was} more texts with a space at an edge and no xml:space")
    return agreed


def check_file(record, run_folder):
    problems = []
    notes = collections.Counter()
    counts = collections.Counter()
    kind = record.get("kind")
    source = os.path.join(CORPUS, record["path"])
    extension = os.path.splitext(record["path"])[1].lower()
    library = READERS[kind][0] if kind in READERS else None
    units_before = None
    slow = False
    scratch = tempfile.mkdtemp(prefix="lint-", dir=run_folder)
    try:
        for run, key, listed, lint_all in (
            ("out", "full", record["changed"], True),
            ("half", "half", record["changedHalf"], False),
            ("alt", "alternate", record["changedAlternate"], False),
        ):
            if not record["outputs"][key]:
                continue
            output = os.path.join(run_folder, run, record["key"] + extension)
            agreed = check_structure(run, source, output, listed, lint_all, scratch, problems, notes)
            if library is None or not agreed:
                continue
            if units_before is None:
                started = time.monotonic()
                units_before = read_units(kind, source)
                slow = time.monotonic() - started > SLOW_SECONDS
            if isinstance(units_before, Exception) or (slow and run != "out"):
                continue
            units_after = read_units(kind, output)
            if isinstance(units_after, Exception):
                problems.append({"check": "output-does-not-open", "run": run, "detail": f"{library}: {units_after!r}"[:300]})
            elif run == "out":
                if kind == "excel" and len(units_before) == len(units_after):
                    units_before = [
                        before._replace(kind="loose") if before.kind == "text" and (CODED.search(before.text) or CODED.search(after.text)) else before
                        for before, after in zip(units_before, units_after)
                    ]
                compare_text(kind, units_before, units_after, record["issues"], RULES, problems, notes, counts)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    if isinstance(units_before, Exception):
        notes[f"{library} cannot read the input: {type(units_before).__name__}"] += 1
    return {"path": record["path"], "key": record["key"], "kind": kind, "problems": problems, "notes": notes, "text": counts}


def rewritten(records):
    choice = sys.argv[2] if len(sys.argv) > 2 else None
    if choice is not None and choice.startswith("@"):
        with open(choice[1:], encoding="utf-8") as lines:
            listed = set(lines.read().split("\n"))
        wanted = lambda path: path in listed  # noqa: E731
    else:
        wanted = lambda path: choice is None or choice not in path  # noqa: E731
    return [record for record in records if any(record.get("outputs", {}).values()) and wanted(record["path"])]


run_over(sys.argv[1], "oracle", rewritten, check_file)

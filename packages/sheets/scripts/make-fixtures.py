"""Builds the workbooks for tests/fixtures and, beside each, what openpyxl reads from it.

Run on the server, from the project folder, then pull the folder back:

    .venv/bin/python packages/sheets/scripts/make-fixtures.py packages/sheets/.tmp/fixtures

Needs openpyxl, lxml, msoffcrypto-tool and LibreOffice (soffice).
"""

import datetime
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from decimal import Decimal
from pathlib import Path

import msoffcrypto
import openpyxl
from lxml import etree
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.utils.datetime import CALENDAR_MAC_1904

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
RELATIONSHIPS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
STRICT = {
    MAIN: "http://purl.oclc.org/ooxml/spreadsheetml/main",
    RELATIONSHIPS: "http://purl.oclc.org/ooxml/officeDocument/relationships",
}


def shown(value):
    """A cell value as @odt/sheets is meant to show it."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, datetime.timedelta):
        # A duration stays the number of days it is stored as.
        value = value.total_seconds() / 86400
    if isinstance(value, float):
        text = format(Decimal(repr(float("%.15g" % value))), "f")
        return text.rstrip("0").rstrip(".") if "." in text else text
    if isinstance(value, datetime.datetime):
        whole_day = value.time() == datetime.time(0)
        return value.strftime("%Y-%m-%d" if whole_day else "%Y-%m-%d %H:%M:%S")
    if isinstance(value, datetime.date):
        return value.isoformat()
    if isinstance(value, datetime.time):
        return value.strftime("%H:%M:%S")
    return str(value)


def expected(path):
    """What openpyxl reads: visible worksheets, rows cut after their last value."""
    sheets = []
    workbook = openpyxl.load_workbook(path, data_only=True)
    for sheet in workbook.worksheets:
        if sheet.sheet_state != "visible":
            continue
        rows = [[shown(value) for value in row] for row in sheet.iter_rows(values_only=True)]
        for row in rows:
            while row and row[-1] == "":
                row.pop()
        while rows and not rows[-1]:
            rows.pop()
        sheets.append({"name": sheet.title, "rows": rows})
    return sheets


def save_expected(path):
    Path(path).with_suffix(".json").write_text(
        json.dumps(expected(path), ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )


def fill(workbook, early_dates):
    people = workbook.active
    people.title = "People"
    people.append(["Name", "Employee ID", "Salary", "Active", "Joined", "Note"])
    people.append(["Ramesh Kumar", "00123", 45000, True, datetime.date(2019, 4, 1), "  padded  "])
    people.append(["Zoë Åström", "00124", 0.1 + 0.2, False, datetime.date(2024, 2, 29)])
    people.append(["李小龍", None, 1 / 3, None, None, "two\nlines"])
    people.append([])
    people.append([None, None, None, None, None, "after a blank row"])
    people.append(["Total", None, "=SUM(C2:C4)", None, None, "=C2/0"])
    people["B9"] = CellRichText("plain ", TextBlock(InlineFont(b=True), "bold"), " and <markup> & more")
    people["A10"] = 123456789012345
    people["B10"] = 1e20
    people["C10"] = -17.5
    people["D10"] = 0.25
    people["D10"].number_format = "0%"
    for cell in people["E"][1:4]:
        cell.number_format = "mm-dd-yy"

    dates = workbook.create_sheet("Dates & times")
    dates.append(["Format", "Value"])
    samples = [
        ("m/d/yy h:mm", datetime.datetime(2023, 1, 15, 10, 30, 0)),
        ("h:mm:ss", datetime.time(9, 5, 7)),
        ("dd/mm/yyyy", datetime.date(1999, 12, 31)),
        ("[$-409]d\\ mmm\\ yyyy;@", datetime.date(2030, 7, 4)),
        ("yyyy-mm-dd hh:mm:ss", datetime.datetime(2001, 2, 3, 23, 59, 59)),
        ("d-mmm-yy", 36526),
        ('0.00 "days"', 2.5),
        ("#,##0.00_);[Red](#,##0.00)", 1234.5),
        ("[h]:mm:ss", 1.5),
        ("General", 45000),
    ]
    if early_dates:
        # Either side of the 29 February 1900 that only Excel's 1900 date system has.
        samples += [("mm-dd-yy", datetime.datetime(1900, month, day)) for month, day in [(1, 1), (2, 28), (3, 1)]]
    for number_format, value in samples:
        dates.append([number_format, value])
        dates.cell(dates.max_row, 2).number_format = number_format

    lookup = workbook.create_sheet("Lookup")
    lookup.append(["hidden", "sheet"])
    lookup.sheet_state = "hidden"

    last = workbook.create_sheet("Last")
    last["C3"] = "alone at C3"


def convert(source, target_format, outdir):
    profile = tempfile.mkdtemp(prefix="odt-lo-sheets-")
    try:
        subprocess.run(
            ["soffice", f"-env:UserInstallation=file://{profile}", "--headless",
             "--convert-to", target_format, "--outdir", str(outdir), str(source)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=300,
        )
    finally:
        shutil.rmtree(profile, ignore_errors=True)


def rewrite_parts(source, target, change):
    """Copies a package, passing each XML part through `change(name, bytes) -> bytes`."""
    with zipfile.ZipFile(source) as archive, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as out:
        for info in archive.infolist():
            data = archive.read(info.filename)
            if info.filename.endswith((".xml", ".rels")):
                data = change(info.filename, data)
            out.writestr(info.filename, data)


def with_prefix(root, prefix):
    """The same tree with the main namespace bound to a prefix instead of being the default."""
    def copy(element, parent):
        if parent is None:
            twin = etree.Element(element.tag, dict(element.attrib), nsmap={prefix: MAIN, "r": RELATIONSHIPS})
        else:
            twin = etree.SubElement(parent, element.tag, dict(element.attrib))
        twin.text, twin.tail = element.text, element.tail
        for child in element:
            copy(child, twin)
        return twin

    return copy(root, None)


def prefixed(name, data):
    if not name.startswith("xl/") or name.endswith(".rels"):
        return data
    root = with_prefix(etree.fromstring(data), "x")
    if name == "xl/worksheets/sheet1.xml":
        # A producer may leave out the references; cells then follow one another.
        row = root.find(f".//{{{MAIN}}}row[@r='2']")
        del row.attrib["r"]
        for cell in row:
            del cell.attrib["r"]
        # It may write a date as ISO 8601 text instead of a serial number.
        cell = root.find(f".//{{{MAIN}}}c[@r='E3']")
        cell.set("t", "d")
        cell.find(f"{{{MAIN}}}v").text = "2024-02-29T00:00:00Z"
        # Excel writes all 17 digits of a double, float noise included.
        root.find(f".//{{{MAIN}}}c[@r='C3']/{{{MAIN}}}v").text = "0.30000000000000004"
        # Phonetic guides repeat the text in another script and are not part of it.
        item = root.find(f".//{{{MAIN}}}c[@r='A4']/{{{MAIN}}}is")
        guide = etree.SubElement(item, f"{{{MAIN}}}rPh", {"sb": "0", "eb": "3"})
        etree.SubElement(guide, f"{{{MAIN}}}t").text = "リ・シャオロン"
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


def strict(_name, data):
    text = data.decode("utf-8")
    for transitional, iso in STRICT.items():
        text = text.replace(transitional, iso)
    return text.encode("utf-8")


def main(outdir):
    outdir.mkdir(parents=True, exist_ok=True)

    workbook = openpyxl.Workbook()
    fill(workbook, early_dates=True)
    workbook.save(outdir / "openpyxl.xlsx")
    save_expected(outdir / "openpyxl.xlsx")

    workbook = openpyxl.Workbook()
    workbook.epoch = CALENDAR_MAC_1904
    fill(workbook, early_dates=False)
    workbook.save(outdir / "mac-1904.xlsx")
    save_expected(outdir / "mac-1904.xlsx")

    # LibreOffice writes a shared-string table, its own styles, and the values of formulas.
    with tempfile.TemporaryDirectory() as scratch:
        convert(outdir / "openpyxl.xlsx", "xlsx", scratch)
        shutil.move(os.path.join(scratch, "openpyxl.xlsx"), outdir / "libreoffice.xlsx")
        convert(outdir / "openpyxl.xlsx", "xls", scratch)
        shutil.move(os.path.join(scratch, "openpyxl.xls"), outdir / "legacy.xls")
    save_expected(outdir / "libreoffice.xlsx")

    rewrite_parts(outdir / "openpyxl.xlsx", outdir / "prefixed.xlsx", prefixed)
    save_expected(outdir / "prefixed.xlsx")

    # openpyxl does not read the Strict namespaces; the content is that of libreoffice.xlsx.
    rewrite_parts(outdir / "libreoffice.xlsx", outdir / "strict.xlsx", strict)
    shutil.copy(outdir / "libreoffice.json", outdir / "strict.json")

    encrypted = io.BytesIO()
    with open(outdir / "openpyxl.xlsx", "rb") as plain:
        msoffcrypto.OfficeFile(plain).encrypt("secret", encrypted)
    (outdir / "encrypted.xlsx").write_bytes(encrypted.getvalue())


main(Path(sys.argv[1]))

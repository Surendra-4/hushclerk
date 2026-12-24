#!/usr/bin/env python3
"""Builds the small payroll that the PayslipSplit tests of the site run on.

    .venv/bin/python site/e2e/fixtures/payslip/make-fixtures.py OUT_DIR

The pages are drawn by the generator of the payslip engine's own fixtures, so they look like the
payrolls the engine is tested on. Written into OUT_DIR:

- payroll.pdf: a cover page, then a payslip for each of twelve employees, the fourth one's running
  over two pages;
- employees.xlsx: the employee list, with the dates of birth as real date cells;
- payroll.json: the list as the site reads it, and the employee every page belongs to;
- scanned.pdf: three pages that are pictures only.

The PDFs are reproducible: fixed seed, no timestamps.
"""

import datetime
import importlib.util
import io
import json
import random
import sys
from pathlib import Path

import openpyxl
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[4]
HEADERS = ["Emp Code", "Employee Name", "PAN", "Date of Birth", "Department"]
TWO_PAGES = 3


def engine_generator():
    """The module that draws the payslip engine's fixtures. Its file name is no module name, hence the loader."""
    spec = importlib.util.spec_from_file_location("make_payroll_pdf", ROOT / "packages/payslip/scripts/make-payroll-pdf.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    draw = engine_generator()
    rng = random.Random(20261130)

    scenario = draw.Scenario("payroll", draw.people(12, rng, draw.TRICKY_NAMES))
    draw.cover_page(scenario.canvas, scenario.width, scenario.height, len(scenario.staff))
    scenario.page(None)
    for index, person in enumerate(scenario.staff):
        draw.slip_lines(scenario.canvas, person, scenario.width, scenario.height)
        scenario.page(index)
        if index == TWO_PAGES:
            draw.second_page(scenario.canvas, person, scenario.width, scenario.height, rng)
            scenario.page(index)
    scenario.canvas.save()
    (out / "payroll.pdf").write_bytes(scenario.buffer.getvalue())

    born = [datetime.date(1968 + rng.randrange(34), rng.randrange(1, 13), rng.randrange(1, 29)) for _ in scenario.staff]
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.title = "Employees"
    sheet.append(HEADERS)
    for person, birthday in zip(scenario.staff, born):
        sheet.append([person["id"], person["name"], person["pan"], birthday, person["department"]])
        # Shown as 14-May-90 in Excel; the site reads the date itself, whatever its format.
        sheet.cell(row=sheet.max_row, column=4).number_format = "DD-MMM-YY"
    workbook.save(out / "employees.xlsx")

    truth = {
        "headers": HEADERS,
        "rows": [
            [person["id"], person["name"], person["pan"], birthday.isoformat(), person["department"]]
            for person, birthday in zip(scenario.staff, born)
        ],
        "idColumn": 0,
        "nameColumn": 1,
        "panColumn": 2,
        "birthColumn": 3,
        "pages": scenario.pages,
    }
    (out / "payroll.json").write_text(json.dumps(truth, indent=1) + "\n")

    buffer = io.BytesIO()
    scan = canvas.Canvas(buffer, pagesize=A4, invariant=1, pageCompression=1)
    for _ in range(3):
        draw.scan_page(scan, A4[0], A4[1], rng)
        scan.showPage()
    scan.save()
    (out / "scanned.pdf").write_bytes(buffer.getvalue())


if __name__ == "__main__":
    main()

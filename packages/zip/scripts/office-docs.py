#!/usr/bin/env python3
"""Makes a small Word, Excel and PowerPoint file with python-docx, openpyxl and python-pptx, and
prints the text of such a file as those libraries read it. Used by office-check.ts.

    .venv/bin/python office-docs.py make DIR
    .venv/bin/python office-docs.py text FILE
"""

import sys
from pathlib import Path

import docx
import openpyxl
import pptx

COMPANY = "ACME Corp"


def make(folder):
    folder.mkdir(parents=True, exist_ok=True)

    document = docx.Document()
    document.add_heading("Quarterly report", level=1)
    document.add_paragraph(f"The total for {COMPANY} is due on Friday.")
    table = document.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "Client"
    table.cell(0, 1).text = COMPANY
    document.save(folder / "sample.docx")

    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.title = "Invoices"
    sheet.append(["Client", "Amount"])
    sheet.append([COMPANY, 1200.5])
    sheet.append([f"{COMPANY} (second office)", 310])
    workbook.save(folder / "sample.xlsx")

    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = f"Proposal for {COMPANY}"
    slide.placeholders[1].text = f"{COMPANY} asked for three options."
    deck.save(folder / "sample.pptx")


def text(path):
    if path.suffix == ".docx":
        document = docx.Document(path)
        yield from (paragraph.text for paragraph in document.paragraphs)
        for table in document.tables:
            yield from (cell.text for row in table.rows for cell in row.cells)
    elif path.suffix == ".xlsx":
        for sheet in openpyxl.load_workbook(path):
            yield from (str(value) for row in sheet.iter_rows(values_only=True) for value in row if value is not None)
    else:
        for slide in pptx.Presentation(path).slides:
            yield from (shape.text_frame.text for shape in slide.shapes if shape.has_text_frame)


if __name__ == "__main__":
    if sys.argv[1] == "make":
        make(Path(sys.argv[2]))
    else:
        print("\n".join(text(Path(sys.argv[2]))))

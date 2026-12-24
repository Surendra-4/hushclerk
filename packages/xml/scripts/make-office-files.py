"""Writes the Office files the tests scan: one Word, one PowerPoint and one Excel file made with
python-docx, python-pptx and openpyxl, and each of them saved again by LibreOffice, which lays
out its XML differently (other prefixes, declarations on inner elements).

    .venv/bin/python packages/xml/scripts/make-office-files.py packages/xml/tests/fixtures/office
    cd packages/xml/tests/fixtures/office
    ../../../../../.venv/bin/python ../../../scripts/lxml-digest.py *.docx *.pptx *.xlsx > digests.json

The text is chosen to need escaping and to leave ASCII: ampersands, angle brackets, quotes,
accents, CJK, an emoji, tabs and line breaks.
"""

import os
import shutil
import subprocess
import sys
import tempfile

from docx import Document
from docx.enum.text import WD_BREAK
from docx.shared import Inches
from openpyxl import Workbook
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.chart import BarChart, Reference
from openpyxl.comments import Comment
from openpyxl.drawing.image import Image as SheetImage
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table, TableStyleInfo
from PIL import Image
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches as SlideInches

LIBREOFFICE_FILTERS = {
    "docx": "MS Word 2007 XML",
    "pptx": "Impress MS PowerPoint 2007 XML",
    "xlsx": "Calc MS Excel 2007 XML",
}


def make_docx(path, picture):
    doc = Document()
    doc.core_properties.title = 'Quarterly report: R&D <draft> "final"'
    doc.core_properties.author = "Zoë Åström"
    doc.add_heading("Résumé & summary", level=1)
    paragraph = doc.add_paragraph("Plain text with an ampersand & and <b>angle brackets</b>. ")
    paragraph.add_run("Bold “curly quotes”, 日本語 and an emoji 😀. ").bold = True
    paragraph.add_run("  leading and trailing spaces  ").italic = True
    run = paragraph.add_run("a tab\there, a line\nbreak, it's \"quoted\"")
    run.add_break(WD_BREAK.PAGE)
    doc.add_paragraph("First item", style="List Bullet")
    doc.add_paragraph("Second item", style="List Number")
    table = doc.add_table(rows=3, cols=3)
    table.style = "Table Grid"
    for row in range(3):
        for column in range(3):
            table.cell(row, column).text = f"R{row}C{column} & co"
    doc.add_picture(picture, width=Inches(1))
    section = doc.sections[0]
    section.header.paragraphs[0].text = "Header: ACME & Sons"
    section.footer.paragraphs[0].text = "Footer — page"
    commented = doc.add_paragraph().add_run("Text with a comment")
    doc.add_comment(commented, text="Is this <right> & final?", author="Zoë", initials="Z")
    doc.save(path)


def make_pptx(path, picture):
    deck = Presentation()
    deck.core_properties.title = "Deck & notes <v2>"

    slide = deck.slides.add_slide(deck.slide_layouts[0])
    slide.shapes.title.text = "Title & subtitle <1>"
    slide.placeholders[1].text = "Zoë — “quoted”"

    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = "Bullets"
    body = slide.placeholders[1].text_frame
    body.text = "First bullet"
    paragraph = body.add_paragraph()
    paragraph.text = "Second & last"
    paragraph.level = 1
    run = paragraph.add_run()
    run.text = " with a bold run"
    run.font.bold = True
    slide.notes_slide.notes_text_frame.text = "Speaker notes & reminders"

    slide = deck.slides.add_slide(deck.slide_layouts[5])
    slide.shapes.title.text = "Shapes"
    box = slide.shapes.add_textbox(SlideInches(1), SlideInches(1.5), SlideInches(4), SlideInches(1))
    box.text_frame.text = "Text box\twith a tab\nand a line break, 日本語 😀"
    table = slide.shapes.add_table(2, 3, SlideInches(1), SlideInches(3), SlideInches(6), SlideInches(1)).table
    for row in range(2):
        for column in range(3):
            table.cell(row, column).text = f"<{row},{column}> & more"
    slide.shapes.add_picture(picture, SlideInches(7), SlideInches(1.5))

    slide = deck.slides.add_slide(deck.slide_layouts[5])
    slide.shapes.title.text = "Chart"
    data = CategoryChartData()
    data.categories = ["East & West", "North", "South"]
    data.add_series("Sales <2026>", (19.2, 21.4, 16.7))
    slide.shapes.add_chart(
        XL_CHART_TYPE.COLUMN_CLUSTERED, SlideInches(1), SlideInches(1.5), SlideInches(6), SlideInches(4), data
    )
    deck.save(path)


def make_xlsx(path, picture):
    book = Workbook()
    book.properties.title = "Book & sheets <v2>"
    book.properties.creator = "Zoë"
    sheet = book.active
    sheet.title = "Summary & totals"
    sheet.append(["Region", "Q1", "Q2", "Note", "Total"])
    rows = [
        ("East & West", 10.5, 20, "a < b"),
        ('North "N"', 7, 8.25, " padded "),
        ("日本", 1, 2, "line\nbreak"),
        ("😀", 3, 4, "it's"),
    ]
    for index, row in enumerate(rows, start=2):
        sheet.append([*row, f"=SUM(B{index}:C{index})"])
    sheet["A1"].font = Font(bold=True)
    sheet["A1"].fill = PatternFill("solid", fgColor="FFFF00")
    sheet["D4"].alignment = Alignment(wrap_text=True)
    sheet.merge_cells("A7:C7")
    sheet["A7"] = "Merged & centred"
    sheet["A8"] = CellRichText("plain ", TextBlock(InlineFont(b=True), "bold & <rich>"), " tail")
    sheet["B2"].comment = Comment("A comment with <angle> & ampersand", "Zoë")
    sheet["A9"] = "link"
    sheet["A9"].hyperlink = "https://example.com/?a=1&b=2"
    choices = DataValidation(type="list", formula1='"Yes,No,Maybe"', allow_blank=True)
    sheet.add_data_validation(choices)
    choices.add("F2:F5")
    sheet.conditional_formatting.add(
        "B2:C5", CellIsRule(operator="greaterThan", formula=["9"], fill=PatternFill("solid", bgColor="FFC7CE"))
    )
    table = Table(displayName="Regions", ref="A1:E5")
    table.tableStyleInfo = TableStyleInfo(name="TableStyleMedium9", showRowStripes=True)
    sheet.add_table(table)
    chart = BarChart()
    chart.title = "Q1 & Q2"
    chart.add_data(Reference(sheet, min_col=2, min_row=1, max_col=3, max_row=5), titles_from_data=True)
    chart.set_categories(Reference(sheet, min_col=1, min_row=2, max_row=5))
    sheet.add_chart(chart, "H2")
    sheet.add_image(SheetImage(picture), "H20")
    book.defined_names["Totals"] = DefinedName("Totals", attr_text="'Summary & totals'!$E$2:$E$5")

    data = book.create_sheet("Data")
    for row in range(1, 40):
        data.append([row, f"item {row}", row * 1.5, None, f"=A{row}*2"])
    book.save(path)


def save_again_with_libreoffice(path, out_dir):
    """Converts a file to its own format, so the result is LibreOffice's rendering of the same content."""
    stem, extension = os.path.splitext(os.path.basename(path))
    extension = extension[1:]
    with tempfile.TemporaryDirectory() as work:
        subprocess.run(
            [
                "soffice",
                f"-env:UserInstallation=file://{work}/profile",
                "--headless",
                "--convert-to",
                f"{extension}:{LIBREOFFICE_FILTERS[extension]}",
                "--outdir",
                f"{work}/out",
                path,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        shutil.move(f"{work}/out/{stem}.{extension}", os.path.join(out_dir, f"{stem}-libreoffice.{extension}"))


def main():
    out_dir = sys.argv[1]
    os.makedirs(out_dir, exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        picture = os.path.join(work, "picture.png")
        Image.new("RGB", (8, 8), (200, 30, 30)).save(picture)
        for name, make in (("report.docx", make_docx), ("deck.pptx", make_pptx), ("book.xlsx", make_xlsx)):
            path = os.path.join(out_dir, name)
            make(path, picture)
            save_again_with_libreoffice(path, out_dir)


main()

"""Builds the sample PDFs the tests and the benchmark read.

    .venv/bin/python packages/pdf-protect/scripts/make-fixtures.py fixtures <dir> <work-dir>
    .venv/bin/python packages/pdf-protect/scripts/make-fixtures.py payslips <count> <file>

`fixtures` writes the reportlab files into <dir>, and into <work-dir> the .docx and .html that
make-fixtures.sh hands to LibreOffice and Chromium. `payslips` writes one payslip per page, the
payroll PDF that bench.ts cuts up.
"""

import io
import random
import sys
from pathlib import Path

from docx import Document
from docx.shared import Inches
from PIL import Image
from pypdf import PdfReader
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FIRST = ["Ramesh", "Sunita", "Arjun", "Meera", "Vikram", "Lakshmi", "Imran", "Kavya", "Deepak", "Anjali"]
LAST = ["Kumar", "Sharma", "Patel", "Iyer", "Singh", "Reddy", "Khan", "Nair", "Gupta", "Das"]
EARNINGS = [("Basic", 30000), ("House rent allowance", 12000), ("Conveyance", 1600), ("Special allowance", 8400)]
DEDUCTIONS = [("Provident fund", 3600), ("Professional tax", 200), ("Income tax", 2150)]


def employee(index):
    rng = random.Random(index)
    letters = "".join(rng.choice("ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(5))
    pan = f"{letters}{rng.randrange(10000):04d}{rng.choice('ABCDEFGH')}"
    name = f"{FIRST[index % len(FIRST)]} {LAST[(index // len(FIRST)) % len(LAST)]}"
    return name, f"EMP{index + 1:04d}", pan


def draw_payslip(c, index, font="Helvetica"):
    name, emp_id, pan = employee(index)
    c.setFont(font, 16)
    c.drawString(20 * mm, 270 * mm, "Acme Textiles Private Limited")
    c.setFont(font, 11)
    y = 258
    for line in ("Payslip for November 2026", f"Employee: {name}", f"Employee ID: {emp_id}", f"PAN: {pan}"):
        c.drawString(20 * mm, y * mm, line)
        y -= 7
    y -= 5
    for label, amount in EARNINGS + DEDUCTIONS:
        c.drawString(20 * mm, y * mm, label)
        c.drawRightString(120 * mm, y * mm, f"{amount + index:,}.00")
        y -= 7
    net = sum(a + index for _, a in EARNINGS) - sum(a + index for _, a in DEDUCTIONS)
    c.drawString(20 * mm, (y - 3) * mm, f"Net pay for {emp_id}: {net:,}.00")
    c.showPage()


def payslips(path, count, embedded_font=True):
    font = "Helvetica"
    if embedded_font:
        pdfmetrics.registerFont(TTFont("DejaVu", FONT))
        font = "DejaVu"
    c = canvas.Canvas(str(path), pagesize=A4)
    c.setTitle("Payslips November 2026")
    c.setAuthor("Acme Payroll")
    for index in range(count):
        draw_payslip(c, index, font)
    c.save()


def form_and_outlines(path):
    c = canvas.Canvas(str(path), pagesize=A4)
    c.setTitle("Declaration \u2014 \u0935\u0947\u0924\u0928 \u092a\u0930\u094d\u091a\u0940")
    c.setAuthor("Jos\u00e9 (payroll)")
    c.setSubject("Parentheses ( and ) and a backslash \\ in a string")
    c.setKeywords("form, outline, link")
    for number, title in enumerate(("Declaration", "\u0938\u093e\u0930\u093e\u0902\u0936 (summary)", "Sign-off"), 1):
        c.bookmarkPage(f"p{number}")
        c.addOutlineEntry(title, f"p{number}", level=0)
        c.setFont("Helvetica", 14)
        c.drawString(20 * mm, 270 * mm, f"Section {number}: tax declaration form")
        if number == 1:
            form = c.acroForm
            c.setFont("Helvetica", 11)
            c.drawString(20 * mm, 250 * mm, "Employee name")
            form.textfield(name="employee", tooltip="Employee name", value="Ramesh Kumar",
                           x=60 * mm, y=247 * mm, width=80 * mm, height=8 * mm, forceBorder=True)
            c.drawString(20 * mm, 235 * mm, "Department")
            form.choice(name="department", tooltip="Department", value="Finance",
                        options=["Finance", "Sales", "Weaving"],
                        x=60 * mm, y=232 * mm, width=80 * mm, height=8 * mm, forceBorder=True)
            c.drawString(20 * mm, 220 * mm, "Old tax regime")
            form.checkbox(name="oldRegime", tooltip="Old tax regime", checked=True,
                          x=60 * mm, y=218 * mm, size=6 * mm)
            c.drawString(20 * mm, 200 * mm, "Payroll help desk")
            c.linkURL("https://example.com/payroll?employee=EMP0001", (20 * mm, 198 * mm, 70 * mm, 206 * mm), relative=0)
        c.showPage()
    c.save()


def noise_image(width, height, seed, mode="RGB"):
    """Random pixels, which hardly compress: what makes a scanned page large."""
    return Image.frombytes(mode, (width, height), random.Random(seed).randbytes(width * height * len(mode)))


def images(path, work):
    """Two pages, each with a JPEG photo and a PNG that has transparency."""
    c = canvas.Canvas(str(path), pagesize=A4)
    c.setTitle("Scanned attendance sheets")
    for page in range(2):
        jpeg = work / f"photo-{page}.jpg"
        noise_image(160, 160, page).save(jpeg, quality=90)
        png = work / f"overlay-{page}.png"
        noise_image(40, 40, 1000 + page, "RGBA").save(png)
        c.setFont("Helvetica", 12)
        c.drawString(20 * mm, 280 * mm, f"Attendance sheet {page + 1} of 2")
        c.drawImage(str(jpeg), 20 * mm, 120 * mm, width=150 * mm, height=150 * mm)
        c.drawImage(ImageReader(str(png)), 20 * mm, 40 * mm, width=60 * mm, height=60 * mm, mask="auto")
        c.showPage()
    c.save()


def incremental_update(source):
    """Appends a second revision by hand: a replaced Info dictionary and an object nothing refers to."""
    reader = PdfReader(io.BytesIO(source))
    size = int(reader.trailer["/Size"])
    root = reader.trailer.raw_get("/Root").idnum
    info = reader.trailer.raw_get("/Info").idnum
    previous = int(source[source.rindex(b"startxref") + 9:].split()[0])
    out = bytearray(source)
    if not out.endswith(b"\n"):
        out += b"\n"
    info_at = len(out)
    out += f"{info} 0 obj\n<< /Title (Payslips, second revision) /Producer (incremental update) >>\nendobj\n".encode()
    orphan_at = len(out)
    out += f"{size} 0 obj\n<< /Note (added by the update, referenced by nothing) >>\nendobj\n".encode()
    xref_at = len(out)
    out += b"xref\n"
    out += f"{info} 1\n{info_at:010d} 00000 n \n".encode()
    out += f"{size} 1\n{orphan_at:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {size + 1} /Root {root} 0 R /Info {info} 0 R /Prev {previous} >>\n".encode()
    out += f"startxref\n{xref_at}\n%%EOF\n".encode()
    return bytes(out)


def word_document(path, work):
    picture = work / "logo.png"
    noise_image(120, 60, 7).save(picture)
    document = Document()
    document.core_properties.title = "Salary statement"
    document.core_properties.author = "Acme Payroll"
    document.add_heading("Salary statement", 0)
    document.add_paragraph("Employee: Sunita Sharma, employee ID EMP0002, PAN FGHIJ5678K.")
    document.add_picture(str(picture), width=Inches(1.5))
    table = document.add_table(rows=1, cols=2)
    table.rows[0].cells[0].text = "Component"
    table.rows[0].cells[1].text = "Amount"
    for label, amount in EARNINGS + DEDUCTIONS:
        cells = table.add_row().cells
        cells[0].text = label
        cells[1].text = f"{amount:,}.00"
    document.add_page_break()
    document.add_heading("Leave balance", 1)
    document.add_paragraph("Casual leave: 4 days. Earned leave: 11 days.")
    document.save(str(path))


def web_page(path):
    rows = "".join(f"<tr><td>{label}</td><td>{amount:,}.00</td></tr>" for label, amount in EARNINGS + DEDUCTIONS)
    path.write_text(
        "<!doctype html><meta charset=utf-8><title>Payslip EMP0003</title>"
        "<style>body{font:14px sans-serif} td{padding:4px 24px 4px 0} h2{break-before:page}</style>"
        "<h1>Acme Textiles Private Limited</h1><p>Payslip for November 2026</p>"
        "<p>Employee: Arjun Patel, employee ID EMP0003, PAN LMNOP9012Q</p>"
        f"<table>{rows}</table><p><a href='https://example.com/help'>Payroll help desk</a></p>"
        "<h2>Year to date</h2><p>Gross pay to date: 416,000.00</p>",
        encoding="utf-8",
    )


def fixtures(out, work):
    out.mkdir(parents=True, exist_ok=True)
    work.mkdir(parents=True, exist_ok=True)
    payslips(out / "reportlab.pdf", 3)
    form_and_outlines(out / "form-outlines.pdf")
    images(out / "images.pdf", work)
    (out / "incremental.pdf").write_bytes(incremental_update((out / "reportlab.pdf").read_bytes()))
    word_document(work / "statement.docx", work)
    web_page(work / "payslip.html")


def main(argv):
    if argv[:1] == ["fixtures"] and len(argv) == 3:
        fixtures(Path(argv[1]), Path(argv[2]))
    elif argv[:1] == ["payslips"] and len(argv) == 3:
        payslips(Path(argv[2]), int(argv[1]))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])

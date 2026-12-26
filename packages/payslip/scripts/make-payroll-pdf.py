#!/usr/bin/env python3
"""Builds the payroll PDFs the payslip tests run on.

Each scenario writes <name>.pdf and <name>.json: the employee list as the site would hand it over,
the employee every page really belongs to, and the problems a correct analysis must report.

    .venv/bin/python packages/payslip/scripts/make-payroll-pdf.py OUT_DIR [--employees N] [--only NAME ...]

The output is reproducible: fixed seed, no timestamps.
"""

import argparse
import io
import json
import random
from pathlib import Path

from PIL import Image
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DictionaryObject, NameObject
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import Table, TableStyle

COMPANY = "Sharma Textiles Pvt. Ltd."
ADDRESS = "Plot 14, MIDC Industrial Area, Andheri East, Mumbai 400093"
YEAR, MONTH = 2026, 11
MONTH_NAME = "November"

GIVEN = [
    "Ramesh", "Suresh", "Anil", "Sunil", "Priya", "Kavita", "Deepak", "Meena", "Arjun", "Pooja",
    "Vikram", "Neha", "Rahul", "Sneha", "Amit", "Divya", "Manoj", "Anjali", "Sanjay", "Rekha",
    "Karthik", "Swati", "Nikhil", "Shreya", "Rohit", "Asha", "Ganesh", "Nisha", "Harish", "Geeta",
    "Imran", "Fatima", "Joseph", "Maria", "Gurpreet", "Simran", "Abdul", "Zainab", "Prakash", "Usha",
]
SURNAME = [
    "Sharma", "Patel", "Verma", "Gupta", "Reddy", "Nair", "Iyer", "Joshi", "Mehta", "Desai",
    "Chopra", "Malhotra", "Rao", "Pillai", "Banerjee", "Mukherjee", "Das", "Shetty", "Kulkarni", "Jain",
    "Khan", "Sheikh", "D'Souza", "Fernandes", "Gill", "Sandhu", "Yadav", "Chauhan", "Menon", "Bhat",
]
# Names that sit inside one another or share a word: the cases a name matcher gets wrong first.
TRICKY_NAMES = [
    "Ramesh Kumar", "Ramesh Kumar Singh", "Lakshmi", "Lakshmi Narayanan", "Anil Kumar", "Sunil Kumar",
]
INITIAL_NAMES = [
    "S. K. Sharma", "R. Lakshmi Narayanan", "K. S. Ramesh", "M. Karthik", "P. V. Sindhu Rao",
    "A. R. Rahman", "T. N. Seshan", "V. Anand", "G. R. Gopinath", "N. R. Narayana Murthy",
]
DESIGNATIONS = ["Machine Operator", "Supervisor", "Accountant", "Store Keeper", "Quality Inspector", "Driver"]
DEPARTMENTS = ["Weaving", "Dyeing", "Finishing", "Accounts", "Stores", "Dispatch"]
SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def shown_id(person):
    """The ID as the slip prints it: as the list writes it, unless a scenario makes the two differ."""
    return person.get("shown_id", person["id"])


def rupees(amount):
    """1250000.5 -> '12,50,000.50': the last three digits, then groups of two."""
    whole, paise = divmod(round(amount * 100), 100)
    digits = str(whole)
    head, tail = digits[:-3], digits[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return ",".join(groups + [tail]) + ".%02d" % paise


def people(count, rng, names=None):
    """Employees with everything a slip prints. Deterministic for a given rng."""
    pool = list(names or [])
    seen = set(pool)
    if count > len(pool) + len(GIVEN) * len(SURNAME):
        raise SystemExit("at most %d employees: every name is used once" % (len(pool) + len(GIVEN) * len(SURNAME)))
    while len(pool) < count:
        name = "%s %s" % (rng.choice(GIVEN), rng.choice(SURNAME))
        if name not in seen:
            seen.add(name)
            pool.append(name)
    staff = []
    for index, name in enumerate(pool[:count]):
        basic = rng.randrange(12000, 90000, 500)
        staff.append({
            "name": name,
            "printed_name": name,
            "id": "EMP%03d" % (index + 1),
            "pan": "".join(rng.choice("ABCDEFGHJKLMNPRSTUVWXYZ") for _ in range(5))
                   + "%04d" % rng.randrange(10000) + rng.choice("ABCDEFGHJKLMNPRSTUVWXYZ"),
            "designation": rng.choice(DESIGNATIONS),
            "department": rng.choice(DEPARTMENTS),
            "joined": "%02d-%s-%d" % (rng.randrange(1, 29), rng.choice(SHORT_MONTHS), rng.randrange(2005, 2026)),
            "account": "5010%010d" % rng.randrange(10 ** 10),
            "uan": "1001%08d" % rng.randrange(10 ** 8),
            "pf": "MH/BAN/0012345/000/%07d" % (700000 + index),
            "basic": basic,
            "hra": round(basic * 0.4),
            "conveyance": 1600,
            "special": rng.randrange(1000, 20000, 250),
            "tds": rng.randrange(0, 6000, 100),
        })
    return staff


def earnings(person):
    return [("Basic", person["basic"]), ("House Rent Allowance", person["hra"]),
            ("Conveyance", person["conveyance"]), ("Special Allowance", person["special"])]


def deductions(person):
    return [("Provident Fund", round(person["basic"] * 0.12)), ("Professional Tax", 200),
            ("Income Tax (TDS)", person["tds"])]


def net_pay(person):
    return sum(v for _, v in earnings(person)) - sum(v for _, v in deductions(person))


def letterhead(c, width, height):
    c.setFont("Helvetica-Bold", 15)
    c.drawString(50, height - 55, COMPANY)
    c.setFont("Helvetica", 8)
    c.drawString(50, height - 68, ADDRESS)
    c.setLineWidth(0.8)
    c.line(50, height - 76, width - 50, height - 76)


def slip_lines(c, person, width, height, photo=None, also=None):
    """A slip drawn as 'Label: value' pairs, each label and value a separate string."""
    letterhead(c, width, height)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(50, height - 98, "Payslip for the month of %s %d" % (MONTH_NAME, YEAR))
    if photo is not None:
        c.drawImage(photo, width - 110, height - 190, 60, 60)
    left = [("Employee ID", shown_id(person)), ("Name", person["printed_name"]),
            ("Designation", person["designation"]), ("Department", person["department"]),
            ("Date of Joining", person["joined"])]
    right = [("PAN", person["pan"]), ("UAN", person["uan"]), ("PF No.", person["pf"]),
             ("Bank A/c", person["account"]), ("Days Paid", "30")]
    if also is not None:
        left += [("Jointly with", shown_id(also)), ("Name", also["printed_name"])]
    y = height - 125
    for label, value in left:
        c.setFont("Helvetica", 9)
        c.drawString(50, y, label + ":")
        c.setFont("Helvetica-Bold", 9)
        c.drawString(135, y, value)
        y -= 14
    y = height - 125
    for label, value in right:
        c.setFont("Helvetica", 9)
        c.drawString(width / 2, y, label + ":")
        c.drawString(width / 2 + 60, y, value)
        y -= 14
    y = height - 235
    c.setFont("Helvetica-Bold", 9)
    c.drawString(50, y, "Earnings")
    c.drawRightString(width / 2 - 30, y, "Amount (Rs.)")
    c.drawString(width / 2, y, "Deductions")
    c.drawRightString(width - 50, y, "Amount (Rs.)")
    c.setFont("Helvetica", 9)
    rows = max(len(earnings(person)), len(deductions(person)))
    for i in range(rows):
        y -= 14
        # The amount is drawn before its label, as right-aligned columns often are, so the text
        # runs backwards along the line.
        if i < len(earnings(person)):
            label, value = earnings(person)[i]
            c.drawRightString(width / 2 - 30, y, rupees(value))
            c.drawString(50, y, label)
        if i < len(deductions(person)):
            label, value = deductions(person)[i]
            c.drawRightString(width - 50, y, rupees(value))
            c.drawString(width / 2, y, label)
    y -= 22
    c.setFont("Helvetica-Bold", 10)
    c.drawString(50, y, "Net Pay")
    c.drawRightString(width - 50, y, "Rs. " + rupees(net_pay(person)))
    c.setFont("Helvetica-Oblique", 7)
    c.drawString(50, 40, "This is a computer-generated payslip and does not require a signature.")


def slip_table(c, person, width, height):
    """The same slip with every value inside a table cell."""
    letterhead(c, width, height)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(50, height - 98, "Salary Slip - %s %d" % (MONTH_NAME, YEAR))
    details = Table([
        ["Emp Code", shown_id(person), "PAN", person["pan"]],
        ["Employee Name", person["printed_name"], "UAN", person["uan"]],
        ["Designation", person["designation"], "PF No.", person["pf"]],
        ["Department", person["department"], "Bank A/c", person["account"]],
        ["Date of Joining", person["joined"], "Days Paid", "30"],
    ], colWidths=[90, 150, 60, 190])
    details.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("FONT", (0, 0), (-1, -1), "Helvetica", 8.5),
        ("BACKGROUND", (0, 0), (0, -1), colors.whitesmoke),
        ("BACKGROUND", (2, 0), (2, -1), colors.whitesmoke),
    ]))
    _, used = details.wrapOn(c, width - 100, height)
    details.drawOn(c, 50, height - 115 - used)
    body = [["Earnings", "Amount (Rs.)", "Deductions", "Amount (Rs.)"]]
    earn, deduct = earnings(person), deductions(person)
    for i in range(max(len(earn), len(deduct))):
        row = list(earn[i]) if i < len(earn) else ["", ""]
        row += list(deduct[i]) if i < len(deduct) else ["", ""]
        body.append([row[0], rupees(row[1]) if row[1] != "" else "", row[2], rupees(row[3]) if row[3] != "" else ""])
    body.append(["Net Pay", "", "", rupees(net_pay(person))])
    pay = Table(body, colWidths=[160, 85, 160, 85])
    pay.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("FONT", (0, 0), (-1, -1), "Helvetica", 8.5),
        ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8.5),
        ("FONT", (0, -1), (-1, -1), "Helvetica-Bold", 8.5),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("ALIGN", (3, 0), (3, -1), "RIGHT"),
    ]))
    _, pay_height = pay.wrapOn(c, width - 100, height)
    pay.drawOn(c, 50, height - 135 - used - pay_height)


def second_page(c, person, width, height, rng):
    """Leave and year-to-date figures: no ID and no name, as on many real second pages."""
    letterhead(c, width, height)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(50, height - 98, "Leave balance and year-to-date totals (continued)")
    c.setFont("Helvetica", 9)
    y = height - 125
    for kind in ("Casual leave", "Sick leave", "Earned leave"):
        c.drawString(50, y, kind)
        c.drawRightString(260, y, "Opening %d" % rng.randrange(4, 12))
        c.drawRightString(360, y, "Availed %d" % rng.randrange(0, 3))
        y -= 14
    y -= 10
    for label, months in (("Gross earnings to date", 8), ("Provident fund to date", 8), ("Income tax to date", 8)):
        c.drawString(50, y, label)
        c.drawRightString(width - 50, y, rupees(person["basic"] * months * 0.9))
        y -= 14
    c.setFont("Helvetica-Oblique", 7)
    c.drawString(50, 40, "Page 2 of 2")


def cover_page(c, width, height, count):
    c.setFont("Helvetica-Bold", 20)
    c.drawCentredString(width / 2, height - 200, COMPANY)
    c.setFont("Helvetica", 13)
    c.drawCentredString(width / 2, height - 230, "Payroll register")
    c.drawCentredString(width / 2, height - 250, "%s %d" % (MONTH_NAME, YEAR))
    c.setFont("Helvetica", 10)
    c.drawCentredString(width / 2, height - 290, "Payslips enclosed: %d" % count)
    c.drawCentredString(width / 2, height - 305, "Prepared by the accounts department")


def register_page(c, staff, width, height):
    """A summary sheet that names many employees at once."""
    letterhead(c, width, height)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(50, height - 98, "Salary register - %s %d" % (MONTH_NAME, YEAR))
    c.setFont("Helvetica", 8)
    y = height - 120
    for number, person in enumerate(staff, start=1):
        c.drawString(50, y, str(number) + ".")
        c.drawString(75, y, shown_id(person))
        c.drawString(140, y, person["printed_name"])
        c.drawRightString(width - 50, y, rupees(net_pay(person)))
        y -= 12


def noise_image(rng, size):
    """Random pixels: every image is different and none of them compresses."""
    return Image.frombytes("RGB", (size, size), rng.randbytes(size * size * 3))


def scan_page(c, width, height, rng):
    """A page that is only a picture, as a scanner produces."""
    c.drawImage(ImageReader(noise_image(rng, 16)), 40, 40, width - 80, height - 80)


def surname_first(name):
    parts = name.split()
    if len(parts) == 1:
        return name.upper()
    return ("%s, %s" % (parts[-1], " ".join(parts[:-1]))).upper()


def printed_with_initials(name, index):
    """The spellings payroll software gives a name with initials: dots dropped, order changed."""
    words = name.replace(".", " ").split()
    initials = [w for w in words if len(w) == 1]
    rest = [w for w in words if len(w) > 1]
    styles = [
        " ".join(rest + initials).upper(),
        " ".join(initials + rest),
        "%s, %s" % (" ".join(rest), ".".join(initials) + "."),
        "%s %s" % (" ".join(i + "." for i in initials), " ".join(rest).upper()),
    ]
    return styles[index % len(styles)]


def share_resources(source):
    """Rewrites a PDF so every page inherits one resource dictionary naming everything in the file."""
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(source)))
    merged = {}
    for page in writer.pages:
        resources = page["/Resources"].get_object()
        for kind, entries in resources.items():
            entries = entries.get_object()
            if isinstance(entries, DictionaryObject):
                bucket = merged.setdefault(kind, DictionaryObject())
                for name in entries:
                    bucket[NameObject(name)] = entries.raw_get(name)
            else:
                merged[kind] = entries
        del page["/Resources"]
    shared = DictionaryObject()
    for kind, entries in merged.items():
        shared[NameObject(kind)] = entries if isinstance(entries, ArrayObject) else writer._add_object(entries)
    writer._root_object["/Pages"].get_object()[NameObject("/Resources")] = writer._add_object(shared)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


class Scenario:
    """Collects pages and what a correct analysis says about them."""

    def __init__(self, name, staff, pagesize=A4):
        self.name = name
        self.staff = staff
        self.buffer = io.BytesIO()
        self.canvas = canvas.Canvas(self.buffer, pagesize=pagesize, invariant=1, pageCompression=1)
        self.width, self.height = pagesize
        self.pages = []
        self.problems = []

    def page(self, employee):
        """Ends the current page, recording the list row it belongs to (None: nobody)."""
        self.canvas.showPage()
        self.pages.append(employee)
        return len(self.pages) - 1

    def problem(self, kind, pages=(), employees=()):
        self.problems.append({"kind": kind, "pages": list(pages), "employees": list(employees)})

    def write(self, out_dir, transform=None):
        self.canvas.save()
        data = self.buffer.getvalue()
        if transform is not None:
            data = transform(data)
        (out_dir / (self.name + ".pdf")).write_bytes(data)
        rows = [[p["id"], p["name"], p["pan"], p["department"]] for p in self.staff]
        truth = {
            "scenario": self.name,
            "period": {"year": YEAR, "month": MONTH},
            "headers": ["Employee ID", "Name", "PAN", "Department"],
            "rows": rows,
            "idColumn": 0,
            "nameColumn": 1,
            "passwordColumn": 2,
            "printedIds": [shown_id(p) for p in self.staff],
            "pages": self.pages,
            "problems": sorted(self.problems, key=lambda p: (p["kind"], p["pages"], p["employees"])),
        }
        (out_dir / (self.name + ".json")).write_text(json.dumps(truth, indent=1) + "\n")


def plain(count, rng):
    s = Scenario("plain", people(count, rng, TRICKY_NAMES))
    for index, person in enumerate(s.staff):
        slip_lines(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def two_page(count, rng):
    s = Scenario("two-page", people(count, rng, TRICKY_NAMES))
    for index, person in enumerate(s.staff):
        slip_lines(s.canvas, person, s.width, s.height)
        s.page(index)
        second_page(s.canvas, person, s.width, s.height, rng)
        s.page(index)
    return s, None


def table(count, rng):
    s = Scenario("table", people(count, rng, TRICKY_NAMES))
    for index, person in enumerate(s.staff):
        slip_table(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def caps_surname_first(count, rng):
    s = Scenario("caps-surname-first", people(count, rng, TRICKY_NAMES))
    for index, person in enumerate(s.staff):
        person["printed_name"] = surname_first(person["name"])
        slip_table(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


# One a prefix of the next.
NUMBER_CHAIN = ["102", "1023", "10234", "102340"]


def number_staff(staff, listed, shown):
    """Gives the staff bare numbers as IDs and fills each slip with longer numbers that contain a colleague's.

    `listed` and `shown` are every employee's ID as the list writes it and as the slip prints it.
    """
    for person, on_list, on_slip in zip(staff, listed, shown):
        person["id"] = on_list
        person["shown_id"] = on_slip
    for index, person in enumerate(staff):
        other = shown_id(staff[(index + 1) % len(staff)])
        another = shown_id(staff[(index + 2) % len(staff)])
        person["account"] = "5010" + other + "0077"
        person["pf"] = "MH/BAN/0012345/000/" + another
        person["uan"] = "1001" + other.rjust(8, "0")
        person["special"] = int(other)


def bare_numbers(count):
    """Employee numbers that nothing else on a slip equals: no day of a month, no year, no day count."""
    return (["42", "57"] + NUMBER_CHAIN + [str(1100 + index) for index in range(count)])[:count]


def numeric_ids(count, rng):
    """Bare numbers as IDs, one a prefix of the next, on pages full of longer numbers that contain them."""
    s = Scenario("numeric-ids", people(count, rng, TRICKY_NAMES))
    numbers = [NUMBER_CHAIN[index] if index < len(NUMBER_CHAIN) else str(1100 + index) for index in range(count)]
    number_staff(s.staff, numbers, numbers)
    for index, person in enumerate(s.staff):
        slip_lines(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def padded_on_page(count, rng):
    """The list as a spreadsheet keeps numbers, leading zeros gone; the payroll prints all six digits."""
    s = Scenario("padded-on-page", people(count, rng, TRICKY_NAMES))
    numbers = bare_numbers(count)
    number_staff(s.staff, numbers, [number.zfill(6) for number in numbers])
    for index, person in enumerate(s.staff):
        slip_lines(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def padded_on_list(count, rng):
    """The other way round: the list keeps all six digits, the payroll prints the bare number."""
    s = Scenario("padded-on-list", people(count, rng, TRICKY_NAMES))
    numbers = bare_numbers(count)
    number_staff(s.staff, [number.zfill(6) for number in numbers], numbers)
    for index, person in enumerate(s.staff):
        slip_lines(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def same_number_twice(count, rng):
    """Two employees whose IDs are one number padded differently, which makes the padding part of the ID."""
    s = Scenario("same-number-twice", people(count, rng, TRICKY_NAMES))
    numbers = (["42", "0042"] + bare_numbers(count)[1:])[:count]
    # The twins are printed as listed; everyone else is padded on the slip only.
    number_staff(s.staff, numbers, numbers[:2] + [number.zfill(6) for number in numbers[2:]])
    stranger = dict(people(1, rng, ["Zubin Mistry"])[0], id="042")
    for index, person in enumerate(s.staff):
        slip_lines(s.canvas, person, s.width, s.height)
        s.page(index)
        if index == 1:
            # A third padding of the same number is neither of the two on the list.
            slip_lines(s.canvas, stranger, s.width, s.height)
            s.problem("unlisted-payslip", pages=[s.page(None)])
    return s, None


def cover(count, rng):
    s = Scenario("cover", people(count, rng, TRICKY_NAMES))
    cover_page(s.canvas, s.width, s.height, count)
    s.problem("unmatched-page", pages=[s.page(None)])
    listed = s.staff[:min(count, 25)]
    register_page(s.canvas, listed, s.width, s.height)
    s.problem("ambiguous-page", pages=[s.page(None)], employees=range(len(listed)))
    for index, person in enumerate(s.staff):
        slip_lines(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def landscape_pages(count, rng):
    s = Scenario("landscape", people(count, rng, TRICKY_NAMES), pagesize=landscape(A4))
    for index, person in enumerate(s.staff):
        slip_table(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def rotated(count, rng):
    """Pages stored on their side and turned upright by /Rotate 90, as a print driver leaves them."""
    s = Scenario("rotated", people(count, rng, TRICKY_NAMES))
    for index, person in enumerate(s.staff):
        # The sheet is stored lying down (reportlab swaps the media box for a rotated page) and
        # everything on it is drawn turned a quarter, so that it reads upright once /Rotate is applied.
        s.canvas.setPageRotation(90)
        s.canvas.transform(0, 1, -1, 0, s.height, 0)
        slip_lines(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def initials(count, rng):
    s = Scenario("initials", people(count, rng, INITIAL_NAMES))
    for index, person in enumerate(s.staff):
        if "." in person["name"]:
            person["printed_name"] = printed_with_initials(person["name"], index)
        slip_table(s.canvas, person, s.width, s.height)
        s.page(index)
    return s, None


def shared_resources(count, rng):
    """A photo per employee, with every page pointing at one dictionary that lists all of them."""
    s = Scenario("shared-resources", people(count, rng, TRICKY_NAMES))
    for index, person in enumerate(s.staff):
        slip_lines(s.canvas, person, s.width, s.height, photo=ImageReader(noise_image(rng, 24)))
        s.page(index)
    return s, share_resources


def scanned(count, rng):
    s = Scenario("scanned", people(count, rng, TRICKY_NAMES))
    for _ in s.staff:
        scan_page(s.canvas, s.width, s.height, rng)
        s.page(None)
    s.problem("no-text", pages=range(len(s.staff)))
    s.problem("missing-employee", employees=range(len(s.staff)))
    return s, None


def problems(count, rng):
    """One of every problem a person has to look at, among otherwise ordinary slips."""
    if count < 10:
        raise SystemExit("the problems scenario needs at least 10 employees")
    s = Scenario("problems", people(count, rng, TRICKY_NAMES))
    stranger = people(1, rng, ["Zubin Mistry"])[0]
    stranger["id"] = "EMP901"
    absent, repeated, twin_a, twin_b, mislabelled, namesake = 2, 4, 5, 6, 7, 8

    cover_page(s.canvas, s.width, s.height, count)
    s.problem("unmatched-page", pages=[s.page(None)])

    # Two payslips for one employee where the others get one: neither is filed.
    repeated_pages = []
    nowhere = [absent]
    for index, person in enumerate(s.staff):
        if index == absent:
            continue
        if index == mislabelled:
            # The slip carries this row's ID but another row's name, as when a list was sorted
            # by one column only.
            person = dict(person, printed_name=s.staff[namesake]["name"])
            slip_lines(s.canvas, person, s.width, s.height)
            s.problem("id-name-conflict", pages=[s.page(None)], employees=[index, namesake])
            nowhere.append(index)
            continue
        slip_lines(s.canvas, person, s.width, s.height)
        number = s.page(None if index == repeated else index)
        if index == repeated:
            repeated_pages.append(number)
        if index == 3:
            scan_page(s.canvas, s.width, s.height, rng)
            s.problem("no-text", pages=[s.page(None)])
        if index == twin_a:
            slip_lines(s.canvas, stranger, s.width, s.height)
            s.problem("unlisted-payslip", pages=[s.page(None)])
        if index == twin_b:
            slip_lines(s.canvas, s.staff[twin_a], s.width, s.height, also=s.staff[twin_b])
            s.problem("ambiguous-page", pages=[s.page(None)], employees=[twin_a, twin_b])

    slip_lines(s.canvas, s.staff[repeated], s.width, s.height)
    repeated_pages.append(s.page(None))
    s.problem("surplus-payslips", pages=repeated_pages, employees=[repeated])
    s.problem("missing-employee", employees=nowhere)
    return s, None


SCENARIOS = {
    "plain": plain,
    "two-page": two_page,
    "table": table,
    "caps-surname-first": caps_surname_first,
    "numeric-ids": numeric_ids,
    "padded-on-page": padded_on_page,
    "padded-on-list": padded_on_list,
    "same-number-twice": same_number_twice,
    "cover": cover,
    "landscape": landscape_pages,
    "rotated": rotated,
    "initials": initials,
    "shared-resources": shared_resources,
    "scanned": scanned,
    "problems": problems,
}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("out_dir", type=Path)
    parser.add_argument("--employees", type=int, default=300)
    parser.add_argument("--only", nargs="*", choices=sorted(SCENARIOS), default=sorted(SCENARIOS))
    args = parser.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)
    for name in args.only:
        scenario, transform = SCENARIOS[name](args.employees, random.Random(20261130))
        scenario.write(args.out_dir, transform)
        print("%-20s %4d pages" % (name, len(scenario.pages)))


if __name__ == "__main__":
    main()

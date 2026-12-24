"""Builds the PowerPoint fixtures for the find-and-replace tests.

    .venv/bin/python packages/replace/scripts/make_powerpoint_fixtures.py [output directory]

python-pptx builds each deck. What it has no API for (runs split by markup, fields, text on layouts
and masters, comments, SmartArt, equations, the order of the slide list) is written as markup and
spliced in with lxml. The output is reproducible byte for byte.
"""

from __future__ import annotations

import io
import re
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from lxml import etree
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.opc.package import Part
from pptx.opc.packuri import PackURI
from pptx.oxml import parse_xml
from pptx.util import Inches

from make_word_fixtures import (
    NAMESPACES,
    SMARTART_PARTS,
    XML_DECLARATION,
    a_run,
    add_smartart,
    package_parts,
    rebind,
    to_strict,
    write_package,
)

P = "http://schemas.openxmlformats.org/presentationml/2006/main"
A14 = "http://schemas.microsoft.com/office/drawing/2010/main"
P188 = "http://schemas.microsoft.com/office/powerpoint/2018/8/main"
XMLNS = " ".join(f'xmlns:{prefix}="{uri}"' for prefix, uri in {**NAMESPACES, "p": P, "a14": A14}.items())

MODERN_COMMENTS = "http://schemas.microsoft.com/office/2018/10/relationships/comments"
MODERN_AUTHORS = "http://schemas.microsoft.com/office/2018/10/relationships/authors"
AUTHOR_ID = "{5C7A0F2E-0000-4000-8000-000000000001}"

BOLD = ' b="1"'
ITALIC = ' i="1"'
UNDERLINE = ' u="sng"'
SMALL = ' sz="900"'


def para(*content: str) -> str:
    return f"<a:p>{''.join(content)}</a:p>"


def field(value: str) -> str:
    """A slide-number field whose cached text is `value`."""
    return (
        '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum">'
        f'<a:rPr lang="en-US"/><a:t>{escape(value)}</a:t></a:fld>'
    )


def element(xml: str) -> etree._Element:
    return parse_xml(f"<p:fixture {XMLNS}>{xml}</p:fixture>")[0]


def set_text(body: etree._Element, *paragraphs: str) -> None:
    """Replaces the paragraphs of a text body (p:txBody, a:txBody, c:rich)."""
    for old in body.findall(f"{{{NAMESPACES['a']}}}p"):
        body.remove(old)
    for paragraph in paragraphs:
        body.append(element(paragraph))


def text_shape(shape_id: int, name: str, frame: tuple[int, int, int, int], *paragraphs: str) -> str:
    x, y, width, height = frame
    return (
        f'<p:sp><p:nvSpPr><p:cNvPr id="{shape_id}" name="{name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
        f'<p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{width}" cy="{height}"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
        f'<p:txBody><a:bodyPr wrap="square" rtlCol="0"><a:spAutoFit/></a:bodyPr><a:lstStyle/>{"".join(paragraphs)}</p:txBody></p:sp>'
    )


def add_text_box(slide, frame: tuple[float, float, float, float], *paragraphs: str):
    box = slide.shapes.add_textbox(*(Inches(value) for value in frame))
    set_text(box.text_frame._txBody, *paragraphs)
    return box


def new_presentation(*layouts: str):
    """A python-pptx presentation that keeps only the named layouts of the default template."""
    deck = Presentation()
    for layout in list(deck.slide_layouts):
        if layout.name not in layouts:
            deck.slide_layouts.remove(layout)
    drop_relationships(deck.part.rels, {RT.PRINTER_SETTINGS})
    drop_relationships(deck.part.package._rels, {RT.THUMBNAIL})
    return deck


def drop_relationships(rels, types: set[str]) -> None:
    for rel_id in [rel_id for rel_id, rel in rels.items() if rel.reltype in types]:
        rels.pop(rel_id)


def layout_named(deck, name: str):
    return next(layout for layout in deck.slide_layouts if layout.name == name)


def add_part(deck, source, name: str, content_type: str, rel_type: str, xml: str) -> str:
    """Adds an XML part related from `source` and returns the relationship id."""
    part = Part(PackURI(name), content_type, deck.part.package, (XML_DECLARATION + xml).encode("utf-8"))
    return source.relate_to(part, rel_type)


def text_deck():
    deck = new_presentation("Title Slide", "Title Only", "Blank")

    slide = deck.slides.add_slide(layout_named(deck, "Title Slide"))
    set_text(slide.shapes.title.text_frame._txBody, para(a_run("Acme", BOLD), a_run(" Pvt Ltd Annual Review")))
    set_text(
        slide.placeholders[1].text_frame._txBody,
        para(a_run("Prepared by A", ITALIC), a_run("cme Pv"), a_run("t Ltd", UNDERLINE), a_run(" for the board")),
    )

    slide = deck.slides.add_slide(layout_named(deck, "Title Only"))
    set_text(slide.shapes.title.text_frame._txBody, para(a_run("Offices of Acme Pvt Ltd")))
    table = slide.shapes.add_table(2, 2, Inches(0.8), Inches(2), Inches(8), Inches(1.5)).table
    cells = [
        para(a_run("Company")),
        para(a_run("Acme", BOLD), a_run(" Pvt Ltd")),
        para(a_run("Slide of")),
        para(field("Acme Pvt"), a_run(" Ltd")),
    ]
    for index, paragraph in enumerate(cells):
        set_text(table.cell(index // 2, index % 2).text_frame._txBody, paragraph)

    slide = deck.slides.add_slide(layout_named(deck, "Blank"))
    group = slide.shapes.add_group_shape()
    add_text_box(group, (0.8, 0.8, 4, 0.5), para(a_run("North: Acme"), a_run(" Pvt Ltd", BOLD)))
    inner = group.shapes.add_group_shape()
    add_text_box(inner, (0.8, 1.6, 4, 0.5), para(a_run("South: Acme Pvt Ltd")))
    slide.shapes._spTree.append(element(equation_shape()))
    add_text_box(
        slide,
        (0.8, 4.4, 6, 1.6),
        para(a_run("Acme"), "<a:br/>", a_run("Pvt Ltd")),
        para(a_run("Acme Pvt Ltd"), '<a:br><a:rPr lang="en-US"/></a:br>', a_run("Pune office")),
    )
    # Runs that PowerPoint split while checking the spelling: they differ in language and flags, not in look.
    add_text_box(
        slide,
        (5.2, 0.8, 4.2, 0.5),
        para(a_run("Checked: Acme", ' dirty="0"'), '<a:r><a:rPr lang="en-GB" err="1"/><a:t> Pvt</a:t></a:r>', a_run(" Ltd")),
    )
    return deck


def equation_shape() -> str:
    """A text box with equations, as PowerPoint 2010 and later save it: older readers get a picture of it."""
    frame = (731520, 2743200, 5486400, 914400)
    equation = '<a14:m><m:oMath><m:r><m:t>{}</m:t></m:r></m:oMath></a14:m>'
    current = text_shape(
        20,
        "Equation box",
        frame,
        para(a_run("Margin of Acme Pvt Ltd: "), equation.format("m=0.42")),
        para(a_run("Globex"), equation.format("+"), a_run(" Corporation")),
    )
    older = text_shape(20, "Equation box", frame, para('<a:r><a:rPr lang="en-US"><a:noFill/></a:rPr><a:t> </a:t></a:r>'))
    return f'<mc:AlternateContent><mc:Choice Requires="a14">{current}</mc:Choice><mc:Fallback>{older}</mc:Fallback></mc:AlternateContent>'


def structure_deck():
    """Slides whose order in the show differs from their file names, with everything that hangs off a slide."""
    deck = new_presentation("Title Only")
    layout = layout_named(deck, "Title Only")
    titles = ["Second in the show: Acme Pvt Ltd", "Third in the show: Acme Pvt Ltd", "First in the show: Acme Pvt Ltd"]
    slides = []
    for title in titles:
        slide = deck.slides.add_slide(layout)
        set_text(slide.shapes.title.text_frame._txBody, para(a_run(title[:-8]), a_run(title[-8:], BOLD)))
        slides.append(slide)
    slide_ids = deck.slides._sldIdLst
    slide_ids.insert(0, slide_ids[2])

    set_text(slides[0].notes_slide.notes_text_frame._txBody, para(a_run("Remind the room that Acme"), a_run(" Pvt Ltd", BOLD), a_run(" pays.")))
    set_text(slides[2].notes_slide.notes_text_frame._txBody, para(a_run("Open with the Acme Pvt Ltd story.")))

    mark = (457200, 6309360, 4572000, 365760)
    layout.shapes._spTree.append(element(text_shape(90, "Layout mark", mark, para(a_run("Layout of Acme", SMALL), a_run(" Pvt Ltd", SMALL + BOLD)))))
    master_mark = (4754880, 6309360, 3931920, 365760)
    deck.slide_masters[0].shapes._spTree.append(element(text_shape(91, "Master mark", master_mark, para(a_run("© Acme Pvt Ltd", SMALL)))))
    notes_mark = (457200, 8503920, 5943600, 365760)
    deck.notes_master.shapes._spTree.append(element(text_shape(92, "Notes mark", notes_mark, para(a_run("Acme Pvt Ltd speaker notes", SMALL)))))

    add_part(
        deck,
        deck.part,
        "/ppt/commentAuthors.xml",
        "application/vnd.openxmlformats-officedocument.presentationml.commentAuthors+xml",
        RT.COMMENT_AUTHORS,
        f'<p:cmAuthorLst xmlns:p="{P}"><p:cmAuthor id="0" name="Reviewer" initials="R" lastIdx="1" clrIdx="0"/></p:cmAuthorLst>',
    )
    add_part(
        deck,
        slides[0].part,
        "/ppt/comments/comment1.xml",
        "application/vnd.openxmlformats-officedocument.presentationml.comments+xml",
        RT.COMMENTS,
        f'<p:cmLst xmlns:p="{P}"><p:cm authorId="0" dt="2026-01-05T10:00:00.000" idx="1"><p:pos x="10" y="10"/>'
        "<p:text>Is Acme Pvt Ltd still the client &amp; sponsor?</p:text></p:cm></p:cmLst>",
    )
    add_part(
        deck,
        deck.part,
        "/ppt/authors.xml",
        "application/vnd.ms-powerpoint.authors+xml",
        MODERN_AUTHORS,
        f'<p188:authorLst xmlns:p188="{P188}"><p188:author id="{AUTHOR_ID}" name="Reviewer" initials="R" userId="reviewer" providerId="None"/></p188:authorLst>',
    )
    body = "<p188:txBody><a:bodyPr/><a:lstStyle/>{}</p188:txBody>"
    add_part(
        deck,
        slides[1].part,
        "/ppt/comments/modernComment_101_0.xml",
        "application/vnd.ms-powerpoint.comments+xml",
        MODERN_COMMENTS,
        f'<p188:cmLst xmlns:p188="{P188}" xmlns:a="{NAMESPACES["a"]}">'
        f'<p188:cm id="{{5C7A0F2E-0000-4000-8000-000000000002}}" authorId="{AUTHOR_ID}" created="2026-01-05T10:00:00.000">'
        f'<p188:replyLst><p188:reply id="{{5C7A0F2E-0000-4000-8000-000000000003}}" authorId="{AUTHOR_ID}" created="2026-01-05T11:00:00.000">'
        + body.format(para(a_run("Yes, Acme Pvt Ltd signed again.")))
        + "</p188:reply></p188:replyLst>"
        + body.format(para(a_run("Does Acme"), a_run(" Pvt Ltd", BOLD), a_run(" renew this year?")))
        + "</p188:cm></p188:cmLst>",
    )
    return deck


def chart_smartart_deck():
    deck = new_presentation("Title Only")
    layout = layout_named(deck, "Title Only")

    slide = deck.slides.add_slide(layout)
    set_text(slide.shapes.title.text_frame._txBody, para(a_run("Revenue of Acme Pvt Ltd")))
    data = CategoryChartData()
    data.categories = ["Acme Pvt Ltd North", "Acme Pvt Ltd South", "Line 42"]
    data.add_series("Acme Pvt Ltd", (42, 17, 9))
    chart = slide.shapes.add_chart(XL_CHART_TYPE.BAR_CLUSTERED, Inches(0.8), Inches(1.8), Inches(8), Inches(4.5), data).chart
    chart.has_legend = True
    chart.has_title = True
    set_text(chart.chart_title.text_frame._txBody, para(a_run("Acme", BOLD), a_run(" Pvt Ltd by region")))

    slide = deck.slides.add_slide(layout)
    set_text(slide.shapes.title.text_frame._txBody, para(a_run("Teams")))
    nodes = [a_run("Acme", SMALL + BOLD) + a_run(" Pvt Ltd", SMALL), a_run("Sales", SMALL), a_run("Acme Pvt Ltd Support", SMALL)]
    ids = add_smartart(nodes, lambda kind, xml: add_part(deck, slide.part, f"/ppt/diagrams/{kind}1.xml", *SMARTART_PARTS[kind], xml))
    slide.shapes._spTree.append(
        element(
            '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="30" name="Diagram 1"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>'
            '<p:xfrm><a:off x="457200" y="2286000"/><a:ext cx="8229600" cy="914400"/></p:xfrm>'
            f'<a:graphic><a:graphicData uri="{NAMESPACES["dgm"]}">'
            f'<dgm:relIds r:dm="{ids["data"]}" r:lo="{ids["layout"]}" r:qs="{ids["style"]}" r:cs="{ids["colors"]}"/>'
            "</a:graphicData></a:graphic></p:graphicFrame>"
        )
    )
    return deck


def settle_workbooks(parts: dict[str, bytes]) -> dict[str, bytes]:
    """Fixes the time XlsxWriter stamps on the workbook behind a chart, in its properties and its zip entries."""
    settled = dict(parts)
    for name, data in parts.items():
        if not name.startswith("ppt/embeddings/"):
            continue
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            workbook = {entry: archive.read(entry) for entry in archive.namelist()}
        workbook["docProps/core.xml"] = re.sub(rb"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", b"2026-01-01T00:00:00Z", workbook["docProps/core.xml"])
        buffer = io.BytesIO()
        write_package(buffer, workbook)
        settled[name] = buffer.getvalue()
    return settled


def small_deck(label: str):
    deck = new_presentation("Title Slide", "Title Only")
    slide = deck.slides.add_slide(layout_named(deck, "Title Slide"))
    set_text(slide.shapes.title.text_frame._txBody, para(a_run("Acme", BOLD), a_run(" Pvt Ltd")))
    set_text(slide.placeholders[1].text_frame._txBody, para(a_run(f"{label} of Acme Pvt"), a_run(" Ltd", ITALIC)))
    set_text(slide.notes_slide.notes_text_frame._txBody, para(a_run("Thank Acme "), a_run("Pvt Ltd", BOLD), a_run(" first.")))
    slide = deck.slides.add_slide(layout_named(deck, "Title Only"))
    set_text(slide.shapes.title.text_frame._txBody, para(a_run("Contacts")))
    table = slide.shapes.add_table(1, 2, Inches(0.8), Inches(2), Inches(8), Inches(0.8)).table
    set_text(table.cell(0, 0).text_frame._txBody, para(a_run("Client")))
    set_text(table.cell(0, 1).text_frame._txBody, para(a_run("Acme Pvt"), a_run(" Ltd", BOLD)))
    return deck


def rebind_unusual_producer(parts: dict[str, bytes]) -> dict[str, bytes]:
    a, r = NAMESPACES["a"], NAMESPACES["r"]
    parts = dict(parts)
    parts["ppt/slides/slide1.xml"] = rebind(parts["ppt/slides/slide1.xml"], {"ns0": P, "ns1": a, "ns2": r})
    parts["ppt/slides/slide2.xml"] = rebind(parts["ppt/slides/slide2.xml"], {None: P, "d": a, "rel": r})
    parts["ppt/notesSlides/notesSlide1.xml"] = rebind(parts["ppt/notesSlides/notesSlide1.xml"], {"pres": P, None: a, "rel": r})
    return parts


FIXTURES = {
    "text": (text_deck, None),
    "structure": (structure_deck, None),
    "chart-smartart": (chart_smartart_deck, settle_workbooks),
    "strict": (lambda: small_deck("Strict edition"), to_strict),
    "unusual-producer": (lambda: small_deck("Export"), rebind_unusual_producer),
}


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "powerpoint"
    out.mkdir(parents=True, exist_ok=True)
    for name, (build, convert) in FIXTURES.items():
        parts = package_parts(build())
        write_package(out / f"{name}.pptx", convert(parts) if convert else parts)


if __name__ == "__main__":
    main()

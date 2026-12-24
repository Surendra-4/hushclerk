"""Reads the text of Word and PowerPoint files the way an independent reader sees it.

    .venv/bin/python read_text.py file.docx deck.pptx ... > texts.json

The tests compare what this prints for a fixture with what it prints for the engine's output.
For each file it gives two readings:

  native  what python-docx or python-pptx return through their own API. Null for an ISO Strict
          file, which neither library opens.
  parts   for every XML part, the visible text of each paragraph in document order, read with
          lxml by namespace and local name. python-docx leaves out the runs inside tracked
          insertions, content controls, smart tags and simple fields, and neither library reads
          notes, comments, text boxes or SmartArt, so this is the reading that covers everything.
          Whatever interrupts a paragraph's text (a picture, a footnote mark, an equation)
          shows as U+FFFC.
"""

from __future__ import annotations

import json
import sys
import zipfile

from lxml import etree

OBJECT = "\ufffc"
MARKUP_COMPATIBILITY = "http://schemas.openxmlformats.org/markup-compatibility/2006"
STRICT_MAIN_DOCUMENT = "http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument"


def both(transitional: str) -> set[str]:
    """A Transitional namespace with its ISO Strict twin."""
    area, name = transitional.removeprefix("http://schemas.openxmlformats.org/").split("/2006/")
    return {transitional, f"http://purl.oclc.org/ooxml/{area}/{name}"}


WORD = both("http://schemas.openxmlformats.org/wordprocessingml/2006/main")
DRAWING = both("http://schemas.openxmlformats.org/drawingml/2006/main")
MATH = both("http://schemas.openxmlformats.org/officeDocument/2006/math")
CHART = both("http://schemas.openxmlformats.org/drawingml/2006/chart")
PRESENTATION = both("http://schemas.openxmlformats.org/presentationml/2006/main")
EXTENDED_CHART = "http://schemas.microsoft.com/office/drawing/2014/chartex"
VML = "urn:schemas-microsoft-com:vml"

WORD_NOT_TEXT = {"pPr", "rPr", "sdtPr", "sdtEndPr", "del", "moveFrom", "delText", "delInstrText", "instrText", "fldChar", "rt", "softHyphen"}
WORD_OBJECTS = {
    "drawing", "pict", "object", "sym", "ptab", "footnoteReference", "endnoteReference", "footnoteRef", "endnoteRef",
    "separator", "continuationSeparator", "pgNum", "dayShort", "monthShort", "yearShort", "dayLong", "monthLong",
    "yearLong", "contentPart",
}  # fmt: skip
CHART_STRING_LISTS = {"strCache", "strLit", "lvl"}


def visible_text(node: etree._Element) -> str:
    """The text a paragraph shows, with its line breaks and tabs, and U+FFFC for what is not text."""
    out: list[str] = []
    for child in node:
        if not isinstance(child.tag, str):
            continue
        name = etree.QName(child)
        namespace, local = name.namespace, name.localname
        if namespace in WORD:
            if local == "t":
                out.append(child.text or "")
            elif local == "tab":
                out.append("\t")
            elif local == "cr":
                out.append("\n")
            elif local == "br":
                out.append("\n" if child.get(f"{{{namespace}}}type") in (None, "textWrapping") else OBJECT)
            elif local == "noBreakHyphen":
                out.append("-")
            elif local in WORD_OBJECTS:
                out.append(OBJECT)
            elif local not in WORD_NOT_TEXT:
                out.append(visible_text(child))
        elif namespace in DRAWING:
            if local == "t":
                out.append(child.text or "")
            elif local == "br":
                out.append("\n")
            elif local not in ("pPr", "rPr", "endParaRPr"):
                out.append(visible_text(child))
        elif (namespace in MATH and local in ("oMath", "oMathPara")) or (namespace == MARKUP_COMPATIBILITY and local == "AlternateContent"):
            out.append(OBJECT)
        else:
            out.append(visible_text(child))
    return "".join(out)


def is_deleted(node: etree._Element) -> bool:
    return any(etree.QName(parent).namespace in WORD and etree.QName(parent).localname in ("del", "moveFrom") for parent in node.iterancestors())


def is_chart_string(node: etree._Element) -> bool:
    parent = node.getparent()
    if parent is None:
        return False
    if etree.QName(parent).localname == "tx":
        return True
    holder = parent.getparent()
    return etree.QName(parent).localname == "pt" and holder is not None and etree.QName(holder).localname in CHART_STRING_LISTS


def is_extended_chart_string(node: etree._Element) -> bool:
    """In the newer chart vocabulary a category name is the text of a point under cx:strDim, a number one under cx:numDim."""
    lineage = [etree.QName(ancestor).localname for ancestor in (node, *node.iterancestors())][:3]
    return lineage == ["pt", "lvl", "strDim"] or lineage[:2] == ["v", "txData"]


def part_texts(root: etree._Element) -> list[str]:
    """Every text of a part in document order: paragraphs, old-style WordArt, a chart's strings, old-style PowerPoint comments."""
    texts = []
    for node in root.iter():
        if not isinstance(node.tag, str):
            continue
        name = etree.QName(node)
        namespace, local = name.namespace, name.localname
        if local == "p" and (namespace in WORD or namespace in DRAWING):
            if not is_deleted(node):
                texts.append(visible_text(node))
        elif namespace == VML and local == "textpath":
            # WordArt of the old kind, and so a text watermark, keeps its text in an attribute.
            if node.get("string"):
                texts.append(node.get("string"))
        elif (
            (local == "v" and namespace in CHART and is_chart_string(node))
            or (local == "text" and namespace in PRESENTATION)
            or (namespace == EXTENDED_CHART and is_extended_chart_string(node))
        ):
            texts.append(node.text or "")
    return texts


def read_parts(path: str) -> dict[str, list[str]]:
    parts = {}
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if not name.endswith(".xml"):
                continue
            texts = part_texts(etree.fromstring(archive.read(name)))
            if texts:
                parts[name] = texts
    return parts


def is_strict(path: str) -> bool:
    with zipfile.ZipFile(path) as archive:
        return STRICT_MAIN_DOCUMENT.encode() in archive.read("_rels/.rels")


def native_word(path: str) -> dict[str, list[str]]:
    from docx import Document

    document = Document(path)

    def table_texts(table):
        for row in table.rows:
            for cell in row.cells:
                yield from (paragraph.text for paragraph in cell.paragraphs)
                for inner in cell.tables:
                    yield from table_texts(inner)

    def story_texts(stories):
        return [paragraph.text for story in stories if not story.is_linked_to_previous for paragraph in story.paragraphs]

    sections = list(document.sections)
    return {
        "body": [paragraph.text for paragraph in document.paragraphs],
        "tables": [text for table in document.tables for text in table_texts(table)],
        "headers": story_texts(story for section in sections for story in (section.first_page_header, section.header)),
        "footers": story_texts(story for section in sections for story in (section.first_page_footer, section.footer)),
        "comments": [paragraph.text for comment in document.comments for paragraph in comment.paragraphs],
    }


def native_powerpoint(path: str) -> dict[str, list]:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE

    deck = Presentation(path)

    def paragraphs(text_frame):
        # python-pptx reports a line break as a vertical tab.
        return (paragraph.text.replace("\v", "\n") for paragraph in text_frame.paragraphs)

    def shape_texts(shapes):
        for shape in shapes:
            if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
                yield from shape_texts(shape.shapes)
            elif shape.has_text_frame:
                yield from paragraphs(shape.text_frame)
            elif getattr(shape, "has_table", False):
                for row in shape.table.rows:
                    for cell in row.cells:
                        yield from paragraphs(cell.text_frame)
            elif getattr(shape, "has_chart", False):
                chart = shape.chart
                if chart.has_title:
                    yield from paragraphs(chart.chart_title.text_frame)
                yield from (str(category) for category in chart.plots[0].categories)
                yield from (series.name for series in chart.series)

    return {
        "slides": [list(shape_texts(slide.shapes)) for slide in deck.slides],
        "notes": [list(paragraphs(slide.notes_slide.notes_text_frame)) if slide.has_notes_slide else [] for slide in deck.slides],
        "layouts": [list(shape_texts(layout.shapes)) for layout in deck.slide_layouts],
        "masters": [list(shape_texts(master.shapes)) for master in deck.slide_masters],
    }


def read(path: str) -> dict:
    native = None
    if not is_strict(path):
        native = native_word(path) if path.endswith(".docx") else native_powerpoint(path)
    return {"native": native, "parts": read_parts(path)}


if __name__ == "__main__":
    json.dump({path: read(path) for path in sys.argv[1:]}, sys.stdout, ensure_ascii=False)

"""Builds the Word fixtures for the find-and-replace tests.

    .venv/bin/python packages/replace/scripts/make_word_fixtures.py [output directory]

python-docx assembles each package. The cases it has no API for (runs split by markup, tracked
changes, fields, text boxes, notes, charts, SmartArt) are written as markup and spliced in with
lxml. The output is reproducible byte for byte.
"""

from __future__ import annotations

import io
import struct
import sys
import zipfile
import zlib
from pathlib import Path
from xml.sax.saxutils import escape

from docx import Document
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.opc.packuri import PackURI
from docx.opc.part import Part
from docx.oxml import parse_xml
from docx.shared import Pt
from lxml import etree

NAMESPACES = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "c": "http://schemas.openxmlformats.org/drawingml/2006/chart",
    "dgm": "http://schemas.openxmlformats.org/drawingml/2006/diagram",
    "dsp": "http://schemas.microsoft.com/office/drawing/2008/diagram",
    "wps": "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
    "wpg": "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup",
    "v": "urn:schemas-microsoft-com:vml",
    "o": "urn:schemas-microsoft-com:office:office",
    "w10": "urn:schemas-microsoft-com:office:word",
    "m": "http://schemas.openxmlformats.org/officeDocument/2006/math",
}
XMLNS = " ".join(f'xmlns:{prefix}="{uri}"' for prefix, uri in NAMESPACES.items())
XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

# ISO/IEC 29500 Strict renames the namespaces and, with them, the relationship types built on them.
STRICT_NAMESPACES = {
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main": "http://purl.oclc.org/ooxml/wordprocessingml/main",
    "http://schemas.openxmlformats.org/presentationml/2006/main": "http://purl.oclc.org/ooxml/presentationml/main",
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships": "http://purl.oclc.org/ooxml/officeDocument/relationships",
    "http://schemas.openxmlformats.org/officeDocument/2006/math": "http://purl.oclc.org/ooxml/officeDocument/math",
    "http://schemas.openxmlformats.org/drawingml/2006/main": "http://purl.oclc.org/ooxml/drawingml/main",
    "http://schemas.openxmlformats.org/drawingml/2006/chart": "http://purl.oclc.org/ooxml/drawingml/chart",
    "http://schemas.openxmlformats.org/drawingml/2006/diagram": "http://purl.oclc.org/ooxml/drawingml/diagram",
    "http://schemas.openxmlformats.org/drawingml/2006/picture": "http://purl.oclc.org/ooxml/drawingml/picture",
    "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing": "http://purl.oclc.org/ooxml/drawingml/wordprocessingDrawing",
}

STYLES_WITH_EFFECTS = "http://schemas.microsoft.com/office/2007/relationships/stylesWithEffects"
DIAGRAM_DRAWING = "http://schemas.microsoft.com/office/2007/relationships/diagramDrawing"
KEPT_STYLES = {"Normal", "DefaultParagraphFont", "TableNormal", "NoList", "Header", "HeaderChar", "Footer", "FooterChar", "TableGrid"}
ZIP_DATE = (2026, 1, 1, 0, 0, 0)

BOLD = "<w:b/>"
ITALIC = "<w:i/>"
UNDERLINE = '<w:u w:val="single"/>'
RED = '<w:color w:val="C00000"/>'
LARGE = '<w:sz w:val="32"/>'
SUPERSCRIPT = '<w:vertAlign w:val="superscript"/>'
HEADER_STYLE = '<w:pStyle w:val="Header"/>'
REVISION = 'w:author="Reviewer" w:date="2026-01-05T10:00:00Z"'

BOX_WIDTH = 2743200
BOX_HEIGHT = 571500
EMU_PER_POINT = 12700


def text(value: str) -> str:
    space = ' xml:space="preserve"' if value != value.strip() else ""
    return f"<w:t{space}>{escape(value)}</w:t>"


def run(value: str, props: str = "", attrs: str = "") -> str:
    formatting = f"<w:rPr>{props}</w:rPr>" if props else ""
    return f"<w:r{attrs}>{formatting}{text(value)}</w:r>"


def in_run(content: str) -> str:
    return f"<w:r>{content}</w:r>"


def para(*content: str, props: str = "") -> str:
    formatting = f"<w:pPr>{props}</w:pPr>" if props else ""
    return f"<w:p>{formatting}{''.join(content)}</w:p>"


def element(xml: str) -> etree._Element:
    return parse_xml(f"<w:fixture {XMLNS}>{xml}</w:fixture>")[0]


def elements(xml: str) -> list[etree._Element]:
    return list(parse_xml(f"<w:fixture {XMLNS}>{xml}</w:fixture>"))


def new_document():
    """An empty python-docx document without the bulk of its default template."""
    doc = Document()
    drop_relationships(doc.part.rels, {RT.CUSTOM_XML, RT.FONT_TABLE, RT.NUMBERING, RT.WEB_SETTINGS, STYLES_WITH_EFFECTS})
    drop_relationships(doc.part.package.rels, {RT.THUMBNAIL})
    styles = doc.styles.element
    for child in list(styles):
        name = etree.QName(child).localname
        if name == "latentStyles" or (name == "style" and child.get(f"{{{NAMESPACES['w']}}}styleId") not in KEPT_STYLES):
            styles.remove(child)
    return doc


def drop_relationships(rels, types: set[str]) -> None:
    for rel_id in [rel_id for rel_id, rel in rels.items() if rel.reltype in types]:
        del rels[rel_id]


def add(doc, *blocks: str) -> None:
    """Appends block-level markup to the body."""
    for block in blocks:
        for node in elements(block):
            doc.element.body.sectPr.addprevious(node)


def fill(story, *blocks: str) -> None:
    """Replaces the content of a header, footer or table cell."""
    container = story._element
    for child in list(container):
        if etree.QName(child).localname in ("p", "tbl"):
            container.remove(child)
    for block in blocks:
        container.extend(elements(block))


def add_part(doc, name: str, content_type: str, rel_type: str, xml: str, source=None) -> str:
    """Adds an XML part related from `source` (the main document by default) and returns the relationship id."""
    part = Part(PackURI(name), content_type, (XML_DECLARATION + xml).encode("utf-8"), doc.part.package)
    return (source or doc.part).relate_to(part, rel_type)


def png(width: int = 16, height: int = 16, rgb: tuple[int, int, int] = (0x1F, 0x4E, 0x79)) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    rows = (b"\x00" + bytes(rgb) * width) * height
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")


def package_parts(document) -> dict[str, bytes]:
    buffer = io.BytesIO()
    document.save(buffer)
    with zipfile.ZipFile(buffer) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def write_package(target: Path | io.BytesIO, parts: dict[str, bytes]) -> None:
    """Writes the parts with fixed timestamps and order, so that a rebuild changes no bytes."""
    names = sorted(parts, key=lambda name: (name != "[Content_Types].xml", name != "_rels/.rels", name))
    with zipfile.ZipFile(target, "w") as archive:
        for name in names:
            info = zipfile.ZipInfo(name, ZIP_DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 0
            archive.writestr(info, parts[name])


def to_strict(parts: dict[str, bytes]) -> dict[str, bytes]:
    """The same package with ISO Strict namespaces and relationship types."""
    converted = {}
    for name, data in parts.items():
        if name.endswith((".xml", ".rels")):
            for transitional, strict in STRICT_NAMESPACES.items():
                data = data.replace(f'"{transitional}'.encode(), f'"{strict}'.encode())
        converted[name] = data
    return converted


def rebind(xml: bytes, prefixes: dict[str | None, str]) -> bytes:
    """Re-serializes a part with its namespaces bound to other prefixes (None: the default namespace)."""
    source = etree.fromstring(xml)
    # mc:Ignorable lists prefixes by name, and the ones it names are no longer declared.
    source.attrib.pop(f"{{{NAMESPACES['mc']}}}Ignorable", None)

    def copy(node: etree._Element, parent: etree._Element | None) -> etree._Element:
        attributes = dict(node.attrib)
        made = etree.Element(node.tag, attributes, nsmap=prefixes) if parent is None else etree.SubElement(parent, node.tag, attributes)
        made.text, made.tail = node.text, node.tail
        for child in node:
            copy(child, made)
        return made

    return etree.tostring(copy(source, None), xml_declaration=True, encoding="UTF-8", standalone=True)


def a_run(value: str, attrs: str = "") -> str:
    return f'<a:r><a:rPr lang="en-US"{attrs}/><a:t>{escape(value)}</a:t></a:r>'


def diagram_ids(index: int) -> tuple[str, str, str, str]:
    node, parent_transition, sibling_transition, connection = (f"{{00000000-0000-4000-8000-0000000{index}{n}000}}" for n in "1234")
    return node, parent_transition, sibling_transition, connection


def diagram_data(nodes: list[str], drawing_rel_id: str) -> str:
    """The data part of a SmartArt graphic: the model Office edits. Each node is the DrawingML runs of one box."""
    a, dgm, dsp = (NAMESPACES[prefix] for prefix in ("a", "dgm", "dsp"))
    root = "{00000000-0000-4000-8000-000000000000}"
    empty_text = '<dgm:t><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></dgm:t>'
    points, connections = [], []
    for index, runs in enumerate(nodes):
        node, parent_transition, sibling_transition, connection = diagram_ids(index)
        points.append(
            f'<dgm:pt modelId="{node}"><dgm:prSet phldrT="[Text]"/><dgm:spPr/>'
            f"<dgm:t><a:bodyPr/><a:lstStyle/><a:p>{runs}</a:p></dgm:t></dgm:pt>"
            f'<dgm:pt modelId="{parent_transition}" type="parTrans" cxnId="{connection}"><dgm:prSet/><dgm:spPr/>{empty_text}</dgm:pt>'
            f'<dgm:pt modelId="{sibling_transition}" type="sibTrans" cxnId="{connection}"><dgm:prSet/><dgm:spPr/>{empty_text}</dgm:pt>'
        )
        connections.append(
            f'<dgm:cxn modelId="{connection}" srcId="{root}" destId="{node}" srcOrd="{index}" destOrd="0" '
            f'parTransId="{parent_transition}" sibTransId="{sibling_transition}"/>'
        )
    return (
        f'<dgm:dataModel xmlns:dgm="{dgm}" xmlns:a="{a}"><dgm:ptLst><dgm:pt modelId="{root}" type="doc">'
        '<dgm:prSet loTypeId="urn:microsoft.com/office/officeart/2005/8/layout/default" loCatId="list" '
        'qsTypeId="urn:microsoft.com/office/officeart/2005/8/quickstyle/simple1" qsCatId="simple" '
        'csTypeId="urn:microsoft.com/office/officeart/2005/8/colors/accent1_2" csCatId="accent1" phldr="0"/>'
        f"<dgm:spPr/>{empty_text}</dgm:pt>{''.join(points)}</dgm:ptLst>"
        f"<dgm:cxnLst>{''.join(connections)}</dgm:cxnLst><dgm:bg/><dgm:whole/>"
        '<dgm:extLst><a:ext uri="http://schemas.microsoft.com/office/2008/diagram">'
        f'<dsp:dataModelExt xmlns:dsp="{dsp}" relId="{drawing_rel_id}" minVer="{dgm}"/></a:ext></dgm:extLst></dgm:dataModel>'
    )


def diagram_drawing(nodes: list[str]) -> str:
    """The drawing part of a SmartArt graphic: the rendering Office caches beside the data, and other applications show."""
    a, dgm, dsp = (NAMESPACES[prefix] for prefix in ("a", "dgm", "dsp"))
    width, height, gap = 1700000, 800000, 150000
    shapes = []
    for index, runs in enumerate(nodes):
        frame = f'<a:off x="{index * (width + gap)}" y="0"/><a:ext cx="{width}" cy="{height}"/>'
        shapes.append(
            f'<dsp:sp modelId="{diagram_ids(index)[0]}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr>'
            f'<dsp:spPr><a:xfrm>{frame}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
            '<a:solidFill><a:srgbClr val="DDEBF7"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="1F4E79"/></a:solidFill></a:ln></dsp:spPr>'
            '<dsp:style><a:lnRef idx="2"><a:scrgbClr r="0" g="0" b="0"/></a:lnRef><a:fillRef idx="1"><a:scrgbClr r="0" g="0" b="0"/></a:fillRef>'
            '<a:effectRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="dk1"/></a:fontRef></dsp:style>'
            '<dsp:txBody><a:bodyPr spcFirstLastPara="0" vert="horz" wrap="square" lIns="60960" tIns="60960" rIns="60960" bIns="60960" '
            'numCol="1" spcCol="1270" anchor="ctr" anchorCtr="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>'
            f'<a:p><a:pPr marL="0" lvl="0" indent="0" algn="ctr" defTabSz="711200"><a:buNone/></a:pPr>{runs}</a:p></dsp:txBody>'
            f"<dsp:txXfrm>{frame}</dsp:txXfrm></dsp:sp>"
        )
    return (
        f'<dsp:drawing xmlns:dgm="{dgm}" xmlns:dsp="{dsp}" xmlns:a="{a}"><dsp:spTree>'
        '<dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>'
        f"{''.join(shapes)}</dsp:spTree></dsp:drawing>"
    )


def diagram_definitions() -> dict[str, str]:
    """The layout, style and colour definitions a SmartArt graphic refers to, cut down to one row of boxes."""
    a, dgm, rel = (NAMESPACES[prefix] for prefix in ("a", "dgm", "r"))
    empty_model = '<dgm:dataModel><dgm:ptLst><dgm:pt modelId="0" type="doc"/></dgm:ptLst><dgm:bg/><dgm:whole/></dgm:dataModel>'
    scene = '<dgm:scene3d><a:camera prst="orthographicFront"/><a:lightRig rig="threePt" dir="t"/></dgm:scene3d>'
    return {
        "layout": (
            f'<dgm:layoutDef xmlns:dgm="{dgm}" xmlns:a="{a}" uniqueId="urn:microsoft.com/office/officeart/2005/8/layout/default">'
            '<dgm:title val=""/><dgm:desc val=""/><dgm:catLst><dgm:cat type="list" pri="400"/></dgm:catLst>'
            f"<dgm:sampData>{empty_model}</dgm:sampData><dgm:styleData>{empty_model}</dgm:styleData><dgm:clrData>{empty_model}</dgm:clrData>"
            '<dgm:layoutNode name="diagram"><dgm:varLst><dgm:dir/><dgm:resizeHandles val="exact"/></dgm:varLst>'
            '<dgm:alg type="snake"><dgm:param type="grDir" val="tL"/><dgm:param type="flowDir" val="row"/></dgm:alg>'
            f'<dgm:shape xmlns:r="{rel}" r:blip=""><dgm:adjLst/></dgm:shape><dgm:presOf/>'
            '<dgm:constrLst><dgm:constr type="w" for="ch" forName="node" refType="w"/>'
            '<dgm:constr type="h" for="ch" forName="node" refType="w" refFor="ch" refForName="node" fact="0.6"/></dgm:constrLst><dgm:ruleLst/>'
            '<dgm:forEach name="Name0" axis="ch" ptType="node"><dgm:layoutNode name="node">'
            '<dgm:varLst><dgm:bulletEnabled val="1"/></dgm:varLst><dgm:alg type="tx"/>'
            f'<dgm:shape type="rect" xmlns:r="{rel}" r:blip=""><dgm:adjLst/></dgm:shape>'
            '<dgm:presOf axis="desOrSelf" ptType="node"/><dgm:constrLst/><dgm:ruleLst/></dgm:layoutNode></dgm:forEach>'
            "</dgm:layoutNode></dgm:layoutDef>"
        ),
        "style": (
            f'<dgm:styleDef xmlns:dgm="{dgm}" xmlns:a="{a}" uniqueId="urn:microsoft.com/office/officeart/2005/8/quickstyle/simple1">'
            f'<dgm:title val=""/><dgm:desc val=""/><dgm:catLst><dgm:cat type="simple" pri="10100"/></dgm:catLst>{scene}'
            f'<dgm:styleLbl name="node1">{scene}<dgm:sp3d/><dgm:txPr/><dgm:style><a:lnRef idx="2"><a:scrgbClr r="0" g="0" b="0"/></a:lnRef>'
            '<a:fillRef idx="1"><a:scrgbClr r="0" g="0" b="0"/></a:fillRef><a:effectRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:effectRef>'
            '<a:fontRef idx="minor"><a:schemeClr val="dk1"/></a:fontRef></dgm:style></dgm:styleLbl></dgm:styleDef>'
        ),
        "colors": (
            f'<dgm:colorsDef xmlns:dgm="{dgm}" xmlns:a="{a}" uniqueId="urn:microsoft.com/office/officeart/2005/8/colors/accent1_2">'
            '<dgm:title val=""/><dgm:desc val=""/><dgm:catLst><dgm:cat type="accent1" pri="11200"/></dgm:catLst>'
            '<dgm:styleLbl name="node1"><dgm:fillClrLst meth="repeat"><a:schemeClr val="accent1"/></dgm:fillClrLst>'
            '<dgm:linClrLst meth="repeat"><a:schemeClr val="lt1"/></dgm:linClrLst><dgm:effectClrLst/><dgm:txLinClrLst/>'
            "<dgm:txFillClrLst/><dgm:txEffectClrLst/></dgm:styleLbl></dgm:colorsDef>"
        ),
    }


SMARTART_PARTS = {
    "drawing": ("application/vnd.ms-office.drawingml.diagramDrawing+xml", DIAGRAM_DRAWING),
    "data": ("application/vnd.openxmlformats-officedocument.drawingml.diagramData+xml", RT.DIAGRAM_DATA),
    "layout": ("application/vnd.openxmlformats-officedocument.drawingml.diagramLayout+xml", RT.DIAGRAM_LAYOUT),
    "style": ("application/vnd.openxmlformats-officedocument.drawingml.diagramStyle+xml", RT.DIAGRAM_QUICK_STYLE),
    "colors": ("application/vnd.openxmlformats-officedocument.drawingml.diagramColors+xml", RT.DIAGRAM_COLORS),
}


def add_smartart(nodes: list[str], add) -> dict[str, str]:
    """Adds the five parts of a SmartArt graphic through `add(kind, xml)`, which returns each part's relationship id.

    The drawing goes first: the data part names it by the id the owning part relates it with.
    """
    ids = {"drawing": add("drawing", diagram_drawing(nodes))}
    ids["data"] = add("data", diagram_data(nodes, ids["drawing"]))
    for kind, xml in diagram_definitions().items():
        ids[kind] = add(kind, xml)
    return ids


def bar_chart(title_runs: str, series: str, categories: list[tuple[str, float]]) -> str:
    """A column chart with no workbook behind it: the category names are literals, the series name a cache."""
    a, c = NAMESPACES["a"], NAMESPACES["c"]
    names = "".join(f'<c:pt idx="{index}"><c:v>{escape(name)}</c:v></c:pt>' for index, (name, _) in enumerate(categories))
    values = "".join(f'<c:pt idx="{index}"><c:v>{value}</c:v></c:pt>' for index, (_, value) in enumerate(categories))
    axis = '<c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>'
    return (
        f'<c:chartSpace xmlns:c="{c}" xmlns:a="{a}"><c:chart>'
        f'<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr/></a:pPr>{title_runs}</a:p></c:rich></c:tx><c:overlay val="0"/></c:title>'
        '<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/><c:varyColors val="0"/>'
        '<c:ser><c:idx val="0"/><c:order val="0"/>'
        f'<c:tx><c:strRef><c:f>Sheet1!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>{escape(series)}</c:v></c:pt></c:strCache></c:strRef></c:tx>'
        f'<c:cat><c:strLit><c:ptCount val="{len(categories)}"/>{names}</c:strLit></c:cat>'
        f'<c:val><c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="{len(categories)}"/>{values}</c:numLit></c:val></c:ser>'
        '<c:gapWidth val="150"/><c:axId val="50010001"/><c:axId val="50010002"/></c:barChart>'
        f'<c:catAx><c:axId val="50010001"/>{axis}<c:axPos val="l"/><c:crossAx val="50010002"/></c:catAx>'
        f'<c:valAx><c:axId val="50010002"/>{axis}<c:axPos val="b"/><c:crossAx val="50010001"/></c:valAx>'
        '</c:plotArea><c:legend><c:legendPos val="r"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>'
    )


CHART_EX = "http://schemas.microsoft.com/office/drawing/2014/chartex"


def extended_chart(title_runs: str, series: str, categories: list[tuple[str, float]]) -> str:
    """A chart in the vocabulary of the types Office 2016 added, here a funnel.

    The shape follows a file saved by Word (chartex.docx in Apache POI's test data): category names
    are the text of cx:pt under cx:strDim, numbers the text of cx:pt under cx:numDim, and the series
    name sits in cx:txData.
    """
    a = NAMESPACES["a"]
    count = len(categories)
    names = "".join(f'<cx:pt idx="{index}">{escape(name)}</cx:pt>' for index, (name, _) in enumerate(categories))
    values = "".join(f'<cx:pt idx="{index}">{value}</cx:pt>' for index, (_, value) in enumerate(categories))
    return (
        f'<cx:chartSpace xmlns:a="{a}" xmlns:cx="{CHART_EX}"><cx:chartData><cx:data id="0">'
        f'<cx:strDim type="cat"><cx:f>Sheet1!$A$2:$A${count + 1}</cx:f><cx:lvl ptCount="{count}">{names}</cx:lvl></cx:strDim>'
        f'<cx:numDim type="val"><cx:f>Sheet1!$B$2:$B${count + 1}</cx:f><cx:lvl ptCount="{count}" formatCode="General">{values}</cx:lvl></cx:numDim>'
        "</cx:data></cx:chartData><cx:chart>"
        f'<cx:title pos="t" align="ctr" overlay="0"><cx:tx><cx:rich><a:bodyPr/><a:lstStyle/><a:p>{title_runs}</a:p></cx:rich></cx:tx></cx:title>'
        '<cx:plotArea><cx:plotAreaRegion><cx:series layoutId="funnel" uniqueId="{00000000-0000-4000-8000-00000000C001}">'
        f"<cx:tx><cx:txData><cx:f>Sheet1!$B$1</cx:f><cx:v>{escape(series)}</cx:v></cx:txData></cx:tx>"
        '<cx:dataId val="0"/></cx:series></cx:plotAreaRegion><cx:axis id="0"><cx:catScaling gapWidth="0.06"/><cx:tickLabels/></cx:axis>'
        "</cx:plotArea></cx:chart></cx:chartSpace>"
    )


def inline_graphic(shape_id: int, name: str, uri: str, graphic: str, width: int, height: int) -> str:
    return (
        '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
        f'<wp:extent cx="{width}" cy="{height}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>'
        f'<wp:docPr id="{shape_id}" name="{name} {shape_id}"/><wp:cNvGraphicFramePr/>'
        f'<a:graphic><a:graphicData uri="{uri}">{graphic}</a:graphicData></a:graphic></wp:inline></w:drawing>'
    )


def drawing_shape(content: str, offset: int = 0) -> str:
    return (
        '<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr>'
        f'<a:xfrm><a:off x="{offset}" y="0"/><a:ext cx="{BOX_WIDTH}" cy="{BOX_HEIGHT}"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>'
        '<a:ln w="9525"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr>'
        f"<wps:txbx><w:txbxContent>{content}</w:txbxContent></wps:txbx>"
        '<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="t" anchorCtr="0">'
        "<a:noAutofit/></wps:bodyPr></wps:wsp>"
    )


def vml_shape(shape_id: int, content: str, position: str = "") -> str:
    style = f"{position}width:{BOX_WIDTH // EMU_PER_POINT}pt;height:{BOX_HEIGHT // EMU_PER_POINT}pt"
    return (
        f'<v:rect id="Text Box {shape_id}" style="{style}" filled="f" strokecolor="black">'
        f"<v:textbox><w:txbxContent>{content}</w:txbxContent></v:textbox></v:rect>"
    )


def drawing_text_box(shape_id: int, content: str) -> str:
    """A text box in DrawingML only, as current producers other than Word write it."""
    uri = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape"
    return inline_graphic(shape_id, "Text Box", uri, drawing_shape(content), BOX_WIDTH, BOX_HEIGHT)


def vml_text_box(shape_id: int, content: str) -> str:
    """A text box in VML only, as Word 2007 and compatibility-mode documents store it."""
    return f"<w:pict>{vml_shape(shape_id, content)}</w:pict>"


# The shape type Word defines ahead of every piece of WordArt of the old kind ("plain text").
WORD_ART_TYPE = (
    '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e">'
    '<v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/>'
    '<v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/>'
    '<v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/>'
    '<v:f eqn="sum @6 0 @5"/></v:formulas>'
    '<v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/>'
    '<v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles>'
    '<o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>'
)


def attribute(value: str) -> str:
    return escape(value, {'"': "&quot;"})


def word_art(value: str) -> str:
    """WordArt of the old kind in the text, as Word writes it: the text is the string attribute of v:textpath."""
    return (
        f'<w:pict>{WORD_ART_TYPE}<v:shape id="_x0000_i1027" type="#_x0000_t136" style="width:220pt;height:28.5pt" fillcolor="#1f4e79">'
        f'<v:textpath style="font-family:&quot;Arial Black&quot;;font-size:20pt;v-text-kern:t" trim="t" fitpath="t" string="{attribute(value)}"/>'
        "</v:shape></w:pict>"
    )


def watermark(value: str) -> str:
    """A text watermark as Word's Watermark command leaves it in a header: WordArt behind the page, kept in a gallery control."""
    style = (
        "position:absolute;margin-left:0;margin-top:0;width:468pt;height:117pt;rotation:315;z-index:-251658752;"
        "mso-position-horizontal:center;mso-position-horizontal-relative:margin;"
        "mso-position-vertical:center;mso-position-vertical-relative:margin"
    )
    shape = (
        f'<w:pict>{WORD_ART_TYPE}<v:shape id="PowerPlusWaterMarkObject357476642" o:spid="_x0000_s2049" type="#_x0000_t136" '
        f'style="{style}" o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity=".5"/>'
        f'<v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="{attribute(value)}"/>'
        '<w10:wrap anchorx="margin" anchory="margin"/></v:shape></w:pict>'
    )
    return (
        '<w:sdt><w:sdtPr><w:id w:val="-1318336367"/><w:docPartObj><w:docPartGallery w:val="Watermarks"/><w:docPartUnique/></w:docPartObj></w:sdtPr>'
        f'<w:sdtContent>{para(in_run(f"<w:rPr><w:noProof/></w:rPr>{shape}"), props=HEADER_STYLE)}</w:sdtContent></w:sdt>'
    )


def alternates(requires: str, choice: str, fallback: str) -> str:
    return f'<mc:AlternateContent><mc:Choice Requires="{requires}">{choice}</mc:Choice><mc:Fallback>{fallback}</mc:Fallback></mc:AlternateContent>'


def text_box(shape_id: int, content: str) -> str:
    """A text box as Word saves it: DrawingML for current readers and the same content in VML for old ones."""
    return alternates("wps", drawing_text_box(shape_id, content), vml_text_box(shape_id, content))


def grouped_text_boxes(shape_id: int, first: str, second: str) -> str:
    """Two text boxes in one group, stored twice like a single text box."""
    uri = "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"
    gap = 91440
    width = 2 * BOX_WIDTH + gap
    frame = f'<a:off x="0" y="0"/><a:ext cx="{width}" cy="{BOX_HEIGHT}"/><a:chOff x="0" y="0"/><a:chExt cx="{width}" cy="{BOX_HEIGHT}"/>'
    group = (
        f"<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm>{frame}</a:xfrm></wpg:grpSpPr>"
        f"{drawing_shape(first)}{drawing_shape(second, BOX_WIDTH + gap)}</wpg:wgp>"
    )
    points = width // EMU_PER_POINT, BOX_HEIGHT // EMU_PER_POINT
    second_position = f"position:absolute;left:{(BOX_WIDTH + gap) // EMU_PER_POINT}pt;top:0;"
    fallback = (
        f'<w:pict><v:group id="Group {shape_id}" style="width:{points[0]}pt;height:{points[1]}pt" coordorigin="0,0" coordsize="{points[0]},{points[1]}">'
        f'{vml_shape(shape_id + 1, first, "position:absolute;left:0;top:0;")}{vml_shape(shape_id + 2, second, second_position)}</v:group></w:pict>'
    )
    return alternates("wpg", inline_graphic(shape_id, "Group", uri, group, width, BOX_HEIGHT), fallback)


def notes_part(kind: str, notes: tuple[str, ...]) -> str:
    """A footnotes or endnotes part: the two separators Word always writes, then one paragraph of runs per note."""
    mark = f"<w:r><w:rPr>{SUPERSCRIPT}</w:rPr><w:{kind}Ref/></w:r>"
    body = "".join(f'<w:{kind} w:id="{index}"><w:p>{mark}{runs}</w:p></w:{kind}>' for index, runs in enumerate(notes, 1))
    return (
        f'<w:{kind}s xmlns:w="{NAMESPACES["w"]}">'
        f'<w:{kind} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:{kind}>'
        f'<w:{kind} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:{kind}>'
        f"{body}</w:{kind}s>"
    )


def note_mark(kind: str, note_id: int) -> str:
    return f'<w:r><w:rPr>{SUPERSCRIPT}</w:rPr><w:{kind}Reference w:id="{note_id}"/></w:r>'


def add_notes(doc, kind: str, *notes: str) -> None:
    content_type = f"application/vnd.openxmlformats-officedocument.wordprocessingml.{kind}s+xml"
    rel_type = RT.FOOTNOTES if kind == "footnote" else RT.ENDNOTES
    add_part(doc, f"/word/{kind}s.xml", content_type, rel_type, notes_part(kind, notes))


def split_runs():
    doc = new_document()
    add(
        doc,
        para(run("Acme Pvt Ltd was founded in 1998.")),
        para(run("Acme", BOLD), run(" Pvt Ltd makes industrial fasteners.")),
        para(run("Our partner "), run("Ac", ITALIC), run("me Pvt", BOLD), run(" Ltd", UNDERLINE), run(" ships worldwide.")),
        para(run("Contact "), run("A", RED), run("cme", LARGE), run(" "), run("Pvt", BOLD + ITALIC), run(" Ltd", UNDERLINE), run(" today.")),
        para(run("Write to Acme "), '<w:proofErr w:type="spellStart"/>', run("Pvt"), '<w:proofErr w:type="spellEnd"/>', run(" Ltd for a quote.")),
        para(
            run("Invoices from Acme"),
            '<w:bookmarkStart w:id="1" w:name="company"/>',
            run(" Pvt"),
            '<w:bookmarkEnd w:id="1"/>',
            run(" Ltd are due in 30 days."),
        ),
        para(f'<w:r>{text("Signed for Acme ")}<w:lastRenderedPageBreak/>{text("Pvt Ltd by the director.")}</w:r>'),
        para(run("The seal of Acme"), f'<w:r><w:lastRenderedPageBreak/>{text(" Pvt Ltd is kept in the safe.")}</w:r>'),
        para(
            run("Acme", attrs=' w:rsidR="00A11111"'),
            run(" Pvt", attrs=' w:rsidR="00B22222"'),
            run(" Ltd", attrs=' w:rsidRPr="00C33333"'),
            run(" hired forty people.", attrs=' w:rsidR="00A11111"'),
        ),
        para(run("Acme Pvt Ltd and only "), run("Acme Pvt", BOLD), run(" Ltd may use the logo.")),
        para(run("Staff of Acme"), '<w:permStart w:id="7" w:edGrp="everyone"/>', run(" Pvt"), '<w:permEnd w:id="7"/>', run(" Ltd may edit this line.")),
        para(run("Proofed as "), run("Acme", '<w:lang w:val="en-GB"/>'), run(" Pvt Ltd", "<w:noProof/>"), run(" in two languages.")),
        para(run("Thank you, Ac"), run("me Pvt L", ITALIC), run("td")),
    )
    return doc


def inline_characters():
    doc = new_document()
    tab_stops = '<w:tabs><w:tab w:val="left" w:pos="2880"/></w:tabs>'
    add(
        doc,
        para(f'<w:r>{text("Supplier:")}<w:tab/>{text("Acme Pvt Ltd")}</w:r>', props=tab_stops),
        para(f'<w:r>{text("Acme")}<w:tab/>{text("Pvt Ltd")}</w:r>', props=tab_stops),
        para(run("Acme Pvt"), "<w:r><w:br/></w:r>", run("Ltd")),
        para(f'<w:r>{text("Acme Pvt Ltd")}<w:br/>{text("12 Harbour Road")}</w:r>'),
        para(f'<w:r>{text("Acme")}<w:br w:type="textWrapping"/>{text("Pvt")}<w:cr/>{text("Ltd")}</w:r>'),
        para(f'<w:r>{text("Rolls")}<w:noBreakHyphen/>{text("Royce engines")}</w:r>'),
        para(f'<w:r>{text("Ac")}<w:softHyphen/>{text("me Pvt Ltd uses indus")}<w:softHyphen/>{text("trial glue.")}</w:r>'),
    )
    return doc


def interruptions():
    doc = new_document()
    add(doc, para(run("Globex Corporation owns the building.")))
    picture = doc.add_paragraph()
    picture.add_run("Globex")
    picture.add_run().add_picture(io.BytesIO(png()), width=Pt(12))
    picture.add_run(" Corporation")
    add(
        doc,
        para(run("Globex"), note_mark("footnote", 1), run(" Corporation")),
        para(run("Globex"), '<w:r><w:sym w:font="Wingdings" w:char="F0FC"/></w:r>', run(" Corporation")),
        para(run("Globex"), "<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>", run(" Corporation")),
        para(run("Formula: "), "<m:oMath><m:r><m:t>Globex Corporation</m:t></m:r></m:oMath>"),
        para(run("Globex"), '<w:r><w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/></w:r>', run(" Corporation")),
        para(run("Globex"), '<w:r><w:pict><v:rect style="width:9pt;height:9pt" fillcolor="#1f4e79"/></w:pict></w:r>', run(" Corporation")),
        para(run("Globex"), '<w:r><w:br w:type="column"/></w:r>', run(" Corporation")),
        para(run("Globex"), '<w:r><w:br w:type="page"/></w:r>', run(" Corporation")),
    )
    add_notes(doc, "footnote", run(" Globex Corporation holds the lease."))
    return doc


def revisions_links_fields():
    doc = new_document()
    link = doc.part.relate_to("https://example.com/", RT.HYPERLINK, is_external=True)
    hyperlink_style = '<w:color w:val="0563C1"/><w:u w:val="single"/>'
    field = "<w:r><w:fldChar w:fldCharType=\"{}\"/></w:r>"
    add(
        doc,
        para(run("Acme"), f'<w:ins w:id="1" {REVISION}>{run(" Pvt")}</w:ins>', run(" Ltd signed the lease.")),
        para(
            run("Acme "),
            f'<w:del w:id="2" {REVISION}><w:r><w:delText xml:space="preserve">Holdings </w:delText></w:r></w:del>',
            run("Pvt Ltd agreed to the terms."),
        ),
        para(
            run("Acme"),
            f'<w:del w:id="9" {REVISION}><w:r><w:delText xml:space="preserve"> Holdings</w:delText><w:tab/>'
            '<w:sym w:font="Wingdings" w:char="F0FC"/></w:r></w:del>',
            run(" Pvt Ltd kept its name."),
        ),
        para(
            run("Landlord: "),
            f'<w:del w:id="3" {REVISION}><w:r><w:delText>Globex Corporation</w:delText></w:r></w:del>',
            f'<w:ins w:id="4" {REVISION}>{run("Acme Pvt Ltd")}</w:ins>',
        ),
        para(
            f'<w:moveFromRangeStart w:id="5" {REVISION} w:name="move1"/>',
            f'<w:moveFrom w:id="6" {REVISION}>{run("Globex Corporation moved out.")}</w:moveFrom>',
            '<w:moveFromRangeEnd w:id="5"/>',
        ),
        para(
            f'<w:moveToRangeStart w:id="7" {REVISION} w:name="move1"/>',
            f'<w:moveTo w:id="8" {REVISION}>{run("Acme Pvt")}{run(" Ltd moved in.", ITALIC)}</w:moveTo>',
            '<w:moveToRangeEnd w:id="7"/>',
        ),
        para(run("Globex Corporation still owns the car park.")),
        para(run("See "), f'<w:hyperlink r:id="{link}" w:history="1">{run("Acme Pvt", hyperlink_style)}</w:hyperlink>', run(" Ltd online.")),
        para(
            f'<w:hyperlink w:anchor="company" w:history="1">{run("Ac", hyperlink_style)}{run("me Pvt Ltd", hyperlink_style + BOLD)}</w:hyperlink>',
            run(" is described above."),
        ),
        para(
            run("Client: "),
            '<w:sdt><w:sdtPr><w:alias w:val="Client"/><w:tag w:val="client"/><w:id w:val="101"/><w:text/></w:sdtPr>'
            f'<w:sdtContent>{run("Acme Pvt")}</w:sdtContent></w:sdt>',
            run(" Ltd"),
        ),
        '<w:sdt><w:sdtPr><w:alias w:val="Notice"/><w:id w:val="102"/></w:sdtPr><w:sdtContent>'
        + para(run("Notice: "), run("Acme", BOLD), run(" Pvt Ltd reserves all rights."))
        + "</w:sdtContent></w:sdt>",
        para(
            run("Portal: "),
            f'<w:fldSimple w:instr=" HYPERLINK &quot;https://example.com/Acme Pvt Ltd&quot; ">{run("Acme", hyperlink_style)}{run(" Pvt Ltd portal", hyperlink_style)}</w:fldSimple>',
        ),
        para(
            run("Help desk: "),
            field.format("begin"),
            '<w:r><w:instrText xml:space="preserve"> HYPERLINK "https://example.com/help?company=Acme Pvt Ltd" </w:instrText></w:r>',
            field.format("separate"),
            run("Acme", hyperlink_style),
            run(" Pvt Ltd help desk", hyperlink_style),
            field.format("end"),
        ),
        para(
            '<w:smartTag w:uri="urn:schemas-microsoft-com:office:smarttags" w:element="place">' + run("Acme") + "</w:smartTag>",
            run(" Pvt Ltd is tagged as a place."),
        ),
        para(f'<w:dir w:val="ltr">{run("Acme Pvt")}</w:dir>', f'<w:bdo w:val="ltr">{run(" Ltd")}</w:bdo>', run(" reads left to right.")),
        para(
            "<w:r><w:ruby><w:rubyPr><w:rubyAlign w:val=\"center\"/><w:hps w:val=\"10\"/><w:hpsRaise w:val=\"18\"/><w:hpsBaseText w:val=\"20\"/>"
            '<w:lid w:val="ja-JP"/></w:rubyPr>'
            f'<w:rt>{run("Globex Corporation")}</w:rt><w:rubyBase>{run("Acme Pvt Ltd")}</w:rubyBase></w:ruby></w:r>',
            run(" has a reading aid."),
        ),
    )
    return doc


def text_boxes():
    doc = new_document()
    stored_twice = para(run("Acme", BOLD), run(" Pvt Ltd")) + para(run("Registered office: Pune"))
    add(
        doc,
        para(run("Globex"), in_run(text_box(1, stored_twice)), run(" Corporation")),
        para(in_run(vml_text_box(2, para(run("Legacy box: Acme Pvt"), run(" Ltd", ITALIC))))),
        para(in_run(drawing_text_box(3, para(run("Modern box: "), run("Acme Pvt Ltd", UNDERLINE))))),
        para(in_run(grouped_text_boxes(4, para(run("Left: Acme "), run("Pvt Ltd")), para(run("Right: Acme Pvt Ltd"))))),
        para(run("Globex"), in_run(word_art("Welcome to Acme Pvt Ltd")), run(" Corporation")),
    )
    table = doc.add_table(rows=1, cols=1)
    table.style = "Table Grid"
    fill(table.cell(0, 0), para(run("Cell "), in_run(text_box(7, para(run("Boxed in a cell: Acme Pvt Ltd")))), run(" text")))
    return doc


def stories():
    doc = new_document()
    section = doc.sections[0]
    section.different_first_page_header_footer = True
    fill(section.first_page_header, para(run("Acme Pvt Ltd", BOLD), run(" Employee Handbook")))
    fill(
        section.header,
        watermark('Acme Pvt Ltd & partners: "draft"'),
        para(run("Acme "), run("Pvt Ltd", ITALIC), run(" | Confidential")),
    )
    fill(section.footer, para(run("© 2026 Acme"), run(" Pvt Ltd", BOLD), "<w:r><w:tab/></w:r>", run("All rights reserved")))
    add(
        doc,
        para(run("Welcome to Acme"), run(" Pvt Ltd", BOLD), run("."), note_mark("footnote", 1)),
        para(
            run("Every employee of Acme"),
            '<w:commentRangeStart w:id="0"/>',
            run(" Pvt"),
            '<w:commentRangeEnd w:id="0"/>',
            '<w:r><w:commentReference w:id="0"/></w:r>',
            run(" Ltd receives this handbook."),
            note_mark("endnote", 1),
        ),
    )
    table = doc.add_table(rows=2, cols=2)
    table.style = "Table Grid"
    fill(table.cell(0, 0), para(run("Employer")))
    fill(table.cell(0, 1), para(run("Acme Pvt", BOLD), run(" Ltd")))
    fill(table.cell(1, 0), para(run("Offices")))
    inner = table.cell(1, 1).add_table(rows=1, cols=1)
    inner.style = "Table Grid"
    fill(inner.cell(0, 0), para(run("Acme Pvt Ltd, Pune")))
    add(doc, para(run("This page starts the handbook."), '<w:r><w:br w:type="page"/></w:r>'), para(run("Leave policy follows.")))
    add_notes(doc, "footnote", run(" Acme Pvt Ltd was incorporated in 1998."))
    add_notes(doc, "endnote", run(" Contractors of ") + run("Acme", ITALIC) + run(" Pvt Ltd are covered separately."))
    add_part(
        doc,
        "/word/comments.xml",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml",
        RT.COMMENTS,
        f'<w:comments xmlns:w="{NAMESPACES["w"]}"><w:comment w:id="0" {REVISION} w:initials="R">'
        + para("<w:r><w:annotationRef/></w:r>", run("Check whether Acme"), run(" Pvt Ltd", BOLD), run(" is still the legal name."))
        + "</w:comment></w:comments>",
    )
    add_part(
        doc,
        "/word/glossary/document.xml",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document.glossary+xml",
        RT.GLOSSARY_DOCUMENT,
        f'<w:glossaryDocument xmlns:w="{NAMESPACES["w"]}"><w:docParts><w:docPart><w:docPartPr><w:name w:val="Disclaimer"/>'
        '<w:category><w:name w:val="General"/><w:gallery w:val="autoTxt"/></w:category><w:behaviors><w:behavior w:val="content"/></w:behaviors>'
        '<w:guid w:val="{6B3F1D2A-0000-4000-8000-000000000001}"/></w:docPartPr><w:docPartBody>'
        + para(run("Acme"), run(" Pvt Ltd accepts no liability for errors."))
        + "</w:docPartBody></w:docPart></w:docParts></w:glossaryDocument>",
    )
    return doc


def chart_and_smartart():
    doc = new_document()
    chart = add_part(
        doc,
        "/word/charts/chart1.xml",
        "application/vnd.openxmlformats-officedocument.drawingml.chart+xml",
        RT.CHART,
        bar_chart(
            a_run("Acme", ' b="1"') + a_run(" Pvt Ltd revenue"),
            "Acme Pvt Ltd",
            [("Acme Pvt Ltd North", 42), ("Acme Pvt Ltd South", 17), ("Line 42", 9)],
        ),
    )
    # Word relates and types a chart in the newer vocabulary exactly like any other chart.
    funnel = add_part(
        doc,
        "/word/charts/chartEx1.xml",
        "application/vnd.openxmlformats-officedocument.drawingml.chart+xml",
        RT.CHART,
        extended_chart(
            a_run("Acme", ' b="1"') + a_run(" Pvt Ltd funnel"),
            "Acme Pvt Ltd",
            [("Acme Pvt Ltd East", 42), ("Acme Pvt Ltd West", 17), ("Line 42", 9)],
        ),
    )
    small = ' sz="900"'
    nodes = [a_run("Acme", small + ' b="1"') + a_run(" Pvt Ltd", small), a_run("Sales", small), a_run("Acme Pvt Ltd Support", small)]
    ids = add_smartart(nodes, lambda kind, xml: add_part(doc, f"/word/diagrams/{kind}1.xml", *SMARTART_PARTS[kind], xml))
    chart_frame = f'<c:chart r:id="{chart}"/>'
    funnel_frame = f'<c:chart r:id="{funnel}"/>'
    diagram_frame = f'<dgm:relIds r:dm="{ids["data"]}" r:lo="{ids["layout"]}" r:qs="{ids["style"]}" r:cs="{ids["colors"]}"/>'
    add(
        doc,
        para(run("Revenue of Acme Pvt Ltd by region")),
        para(in_run(inline_graphic(1, "Chart", NAMESPACES["c"], chart_frame, 4572000, 2743200))),
        para(in_run(inline_graphic(2, "Diagram", NAMESPACES["dgm"], diagram_frame, 5400000, 800000))),
        # Only readers that know the newer charts take this one; Word offers the others a picture, left out here.
        para(
            in_run(
                f'<mc:AlternateContent xmlns:cx="{CHART_EX}"><mc:Choice Requires="cx">'
                f'{inline_graphic(3, "Chart", CHART_EX, funnel_frame, 4572000, 2743200)}</mc:Choice></mc:AlternateContent>'
            )
        ),
    )
    return doc


def bound_controls():
    """Content controls bound to stored data. Word shows what the store holds, whatever text the control has."""
    doc = new_document()
    store_id = "{8C2B1D3E-0000-4000-8000-000000000001}"
    store = (
        '<company xmlns="urn:example:fixture"><name>Globex Corporation</name>'
        "<report>Globex Corporation annual report</report></company>"
    )
    item = Part(PackURI("/customXml/item1.xml"), "application/xml", (XML_DECLARATION + store).encode("utf-8"), doc.part.package)
    doc.part.relate_to(item, RT.CUSTOM_XML)
    add_part(
        doc,
        "/customXml/itemProps1.xml",
        "application/vnd.openxmlformats-officedocument.customXmlProperties+xml",
        RT.CUSTOM_XML_PROPS,
        f'<ds:datastoreItem ds:itemID="{store_id}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml">'
        '<ds:schemaRefs><ds:schemaRef ds:uri="urn:example:fixture"/></ds:schemaRefs></ds:datastoreItem>',
        source=item,
    )

    def control(control_id: int, element_name: str, content: str) -> str:
        binding = (
            "<w:dataBinding w:prefixMappings=\"xmlns:ns0='urn:example:fixture'\" "
            f'w:xpath="/ns0:company[1]/ns0:{element_name}[1]" w:storeItemID="{store_id}"/>'
        )
        return f'<w:sdt><w:sdtPr><w:id w:val="{control_id}"/>{binding}<w:text/></w:sdtPr><w:sdtContent>{content}</w:sdtContent></w:sdt>'

    add(
        doc,
        control(201, "report", para(run("Globex Corporation", BOLD), run(" annual report"))),
        para(run("Prepared for "), control(202, "name", run("Globex Corporation")), run(" by its auditors.")),
        para(run("Globex Corporation is typed here as ordinary text.")),
    )
    return doc


def strict():
    doc = new_document()
    fill(doc.sections[0].header, para(run("Acme "), run("Pvt Ltd", ITALIC), run(" | Strict edition")))
    add(doc, para(run("Acme", BOLD), run(" Pvt Ltd files in ISO Strict format."), note_mark("footnote", 1)))
    table = doc.add_table(rows=1, cols=2)
    table.style = "Table Grid"
    fill(table.cell(0, 0), para(run("Registered name")))
    fill(table.cell(0, 1), para(run("Acme Pvt"), run(" Ltd", BOLD)))
    add_notes(doc, "footnote", run(" Acme Pvt Ltd adopted the format in 2024."))
    doc.element.set(f"{{{NAMESPACES['w']}}}conformance", "strict")
    return doc


def unusual_producer():
    """A file whose producer names the main part document2.xml and picks its own namespace prefixes."""
    doc = new_document()
    fill(doc.sections[0].header, para(run("Acme "), run("Pvt Ltd", ITALIC), run(" | Exported")))
    add(doc, para(run("Acme", BOLD), run(" Pvt Ltd exported this file from its records system.")))
    table = doc.add_table(rows=1, cols=2)
    table.style = "Table Grid"
    fill(table.cell(0, 0), para(run("Exported for")))
    fill(table.cell(0, 1), para(run("Acme Pvt"), run(" Ltd", BOLD)))
    doc.part.partname = PackURI("/word/document2.xml")
    return doc


def rebind_unusual_producer(parts: dict[str, bytes]) -> dict[str, bytes]:
    w, r = NAMESPACES["w"], NAMESPACES["r"]
    parts = dict(parts)
    parts["word/document2.xml"] = rebind(parts["word/document2.xml"], {"ns0": w, "ns1": r})
    parts["word/header1.xml"] = rebind(parts["word/header1.xml"], {None: w, "x": w, "rel": r})
    return parts


FIXTURES = {
    "split-runs": (split_runs, None),
    "inline-characters": (inline_characters, None),
    "interruptions": (interruptions, None),
    "revisions-links-fields": (revisions_links_fields, None),
    "text-boxes": (text_boxes, None),
    "stories": (stories, None),
    "chart-smartart": (chart_and_smartart, None),
    "bound-controls": (bound_controls, None),
    "strict": (strict, to_strict),
    "unusual-producer": (unusual_producer, rebind_unusual_producer),
}


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "word"
    out.mkdir(parents=True, exist_ok=True)
    for name, (build, convert) in FIXTURES.items():
        parts = package_parts(build())
        write_package(out / f"{name}.docx", convert(parts) if convert else parts)


if __name__ == "__main__":
    main()

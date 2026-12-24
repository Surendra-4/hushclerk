#!/usr/bin/env python3
"""Builds the Office files under tests/fixtures/excel and tests/fixtures/common.

Run on the dev server, from the repository root:

    .venv/bin/python packages/replace/scripts/make_excel_fixtures.py [output-folder]

The files go to `excel/` and `common/` under the output folder, by default tests/fixtures.

openpyxl, python-docx and python-pptx write the plain files. lxml then adds what they cannot
express: shared strings, header codes, threaded comments, a text box, prefixed and Strict
namespaces. LibreOffice converts the chart workbook so that its chart parts carry cached labels.
Zip timestamps and document dates are fixed, so a rerun only changes the LibreOffice output.
"""
from __future__ import annotations

import datetime
import io
import posixpath
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

from docx import Document
from docx.opc.constants import RELATIONSHIP_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from lxml import etree
from openpyxl import Workbook
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.chart import BarChart, Reference
from openpyxl.comments import Comment
from openpyxl.packaging.custom import IntProperty, StringProperty
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.filters import AutoFilter
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.worksheet.table import Table, TableColumn, TableStyleInfo
from pptx import Presentation
from pptx.util import Inches

DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / 'tests' / 'fixtures'

STAMP = datetime.datetime(2026, 1, 1)

MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
CONTENT_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types'
DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing'
DML = 'http://schemas.openxmlformats.org/drawingml/2006/main'
CHART = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
APP = 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties'
CUSTOM = 'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties'
VT = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes'
THREADED = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments'
XML = 'http://www.w3.org/XML/1998/namespace'

STRICT = {
    MAIN: 'http://purl.oclc.org/ooxml/spreadsheetml/main',
    REL: 'http://purl.oclc.org/ooxml/officeDocument/relationships',
    DRAWING: 'http://purl.oclc.org/ooxml/drawingml/spreadsheetDrawing',
    DML: 'http://purl.oclc.org/ooxml/drawingml/main',
    CHART: 'http://purl.oclc.org/ooxml/drawingml/chart',
    APP: 'http://purl.oclc.org/ooxml/officeDocument/extendedProperties',
    CUSTOM: 'http://purl.oclc.org/ooxml/officeDocument/customProperties',
    VT: 'http://purl.oclc.org/ooxml/officeDocument/docPropsVTypes',
}
STRICT_REL_NAMES = {'extended-properties': 'extendedProperties', 'custom-properties': 'customProperties'}

THREAD_ID = '{22222222-2222-2222-2222-222222222222}'
REPLY_ID = '{33333333-3333-3333-3333-333333333333}'
PERSON_ID = '{11111111-1111-1111-1111-111111111111}'
# The note Excel stores next to a threaded comment for versions that cannot show threads.
LEGACY_THREAD_TEXT = (
    '[Threaded comment]\n\nYour version of Excel allows you to read this threaded comment; however, '
    'any edits to it will get removed if the file is opened in a newer version of Excel. Learn more: '
    'https://go.microsoft.com/fwlink/?linkid=870924\n\nComment:\n    Has Acme Pvt Ltd signed?\n\n'
    'Reply:\n    Yes, Acme Pvt Ltd signed on Monday.'
)


def main_tag(local: str) -> str:
    return f'{{{MAIN}}}{local}'


def to_bytes(root: etree._Element) -> bytes:
    return etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)


class Package:
    """A zip package held in memory: part name to bytes, in archive order."""

    def __init__(self, data: bytes):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            self.parts = {info.filename: archive.read(info) for info in archive.infolist()}

    @classmethod
    def from_saver(cls, save) -> 'Package':
        buffer = io.BytesIO()
        save(buffer)
        return cls(buffer.getvalue())

    def xml(self, name: str) -> etree._Element:
        return etree.fromstring(self.parts[name])

    def put(self, name: str, root: etree._Element) -> None:
        self.parts[name] = to_bytes(root)

    def edit(self, name: str, change) -> None:
        root = self.xml(name)
        change(root)
        self.put(name, root)

    def add(self, name: str, data: bytes, content_type: str | None = None) -> None:
        self.parts[name] = data
        if content_type is None:
            return

        def declare(types: etree._Element) -> None:
            override = etree.SubElement(types, f'{{{CONTENT_TYPES}}}Override')
            override.set('PartName', '/' + name)
            override.set('ContentType', content_type)

        self.edit('[Content_Types].xml', declare)

    def relate(self, owner: str, rel_type: str, target: str, external: bool = False) -> str:
        name = rels_name(owner)
        if name in self.parts:
            root = self.xml(name)
        else:
            root = etree.Element(f'{{{PKG_REL}}}Relationships', nsmap={None: PKG_REL})
        taken = {rel.get('Id') for rel in root}
        number = 1
        while f'rId{number}' in taken:
            number += 1
        rel = etree.SubElement(root, f'{{{PKG_REL}}}Relationship')
        rel.set('Id', f'rId{number}')
        rel.set('Type', rel_type)
        rel.set('Target', target)
        if external:
            rel.set('TargetMode', 'External')
        self.put(name, root)
        return f'rId{number}'

    def targets(self, owner: str, rel_name: str) -> list[str]:
        """Parts an owner is related to by a relationship type ending in `rel_name`, in file order."""
        found = []
        for rel in self.xml(rels_name(owner)):
            if rel.get('Type').endswith('/' + rel_name) and rel.get('TargetMode') != 'External':
                target = rel.get('Target')
                if target.startswith('/'):
                    found.append(target[1:])
                else:
                    found.append(posixpath.normpath(posixpath.join(posixpath.dirname(owner), target)))
        return found

    def sheets(self) -> list[str]:
        return self.targets('xl/workbook.xml', 'worksheet')

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        # Office writes the content types first; openpyxl writes them last.
        names = sorted(self.parts, key=lambda name: name != '[Content_Types].xml')
        with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as archive:
            for name in names:
                info = zipfile.ZipInfo(name, date_time=STAMP.timetuple()[:6])
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                archive.writestr(info, self.parts[name])


def rels_name(owner: str) -> str:
    folder, base = posixpath.split(owner)
    return posixpath.join(folder, '_rels', base + '.rels')


def new_workbook() -> Workbook:
    workbook = Workbook()
    workbook.properties.created = STAMP
    workbook.properties.modified = STAMP
    return workbook


def workbook_package(workbook: Workbook) -> Package:
    pkg = Package.from_saver(workbook.save)

    def fix_date(root: etree._Element) -> None:
        # openpyxl stamps the time of saving, whatever the properties say.
        root.find('{http://purl.org/dc/terms/}modified').text = STAMP.strftime('%Y-%m-%dT%H:%M:%SZ')

    pkg.edit('docProps/core.xml', fix_date)
    return pkg


def share_strings(pkg: Package, keep_inline: frozenset[tuple[str, str]] = frozenset()) -> None:
    """Moves inline strings into xl/sharedStrings.xml, which is how Excel itself stores cell text.

    `keep_inline` names (sheet part, cell) pairs to leave as they are.
    """
    items: list[list[etree._Element]] = []
    index: dict[bytes, int] = {}
    uses = 0
    for sheet in pkg.sheets():
        root = pkg.xml(sheet)
        for cell in root.iter(main_tag('c')):
            if cell.get('t') != 'inlineStr' or (sheet, cell.get('r')) in keep_inline:
                continue
            inline = cell.find(main_tag('is'))
            key = b''.join(etree.tostring(child) for child in inline)
            if key not in index:
                index[key] = len(items)
                items.append(list(inline))
            cell.remove(inline)
            cell.set('t', 's')
            etree.SubElement(cell, main_tag('v')).text = str(index[key])
            uses += 1
        pkg.put(sheet, root)
    table = etree.Element(main_tag('sst'), nsmap={None: MAIN})
    for children in items:
        etree.SubElement(table, main_tag('si')).extend(children)
    table.set('count', str(uses))
    table.set('uniqueCount', str(len(items)))
    pkg.add(
        'xl/sharedStrings.xml',
        to_bytes(table),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml',
    )
    pkg.relate('xl/workbook.xml', REL + '/sharedStrings', 'sharedStrings.xml')


def shared_item(table: etree._Element, text: str) -> etree._Element:
    """The shared string item whose text, across all its runs, is `text`."""
    for item in table:
        if ''.join(item.itertext()) == text:
            return item
    raise KeyError(text)


def add_phonetic_guide(item: etree._Element, start: int, end: int, reading: str) -> None:
    """Gives characters [start, end) of a shared string the reading Japanese Excel stores as typed."""
    guide = etree.SubElement(item, main_tag('rPh'), sb=str(start), eb=str(end))
    etree.SubElement(guide, main_tag('t')).text = reading
    etree.SubElement(item, main_tag('phoneticPr'), fontId='0')


def insert_in_sheet(root: etree._Element, element: etree._Element, before: tuple[str, ...]) -> None:
    """Puts a worksheet child where the schema wants it: ahead of the first of `before`."""
    for child in root:
        if etree.QName(child).localname in before:
            child.addprevious(element)
            return
    root.append(element)


AFTER_HEADER_FOOTER = (
    'rowBreaks', 'colBreaks', 'customProperties', 'cellWatches', 'ignoredErrors', 'smartTags',
    'drawing', 'legacyDrawing', 'legacyDrawingHF', 'drawingHF', 'picture', 'oleObjects', 'controls',
    'webPublishItems', 'tableParts', 'extLst',
)
AFTER_DRAWING = AFTER_HEADER_FOOTER[AFTER_HEADER_FOOTER.index('legacyDrawing'):]


def set_header_footer(pkg: Package, sheet: str, texts: dict[str, object], **flags: str) -> None:
    def change(root: etree._Element) -> None:
        for old in root.findall(main_tag('headerFooter')):
            root.remove(old)
        header_footer = etree.Element(main_tag('headerFooter'))
        for name, value in flags.items():
            header_footer.set(name, value)
        for name, text in texts.items():
            etree.SubElement(header_footer, main_tag(name)).text = text
        insert_in_sheet(root, header_footer, AFTER_HEADER_FOOTER)

    pkg.edit(sheet, change)


def paragraph(*runs: tuple[str, str]) -> str:
    """One DrawingML paragraph; each run is (text, extra run-property attributes)."""
    return '<a:p>' + ''.join(
        f'<a:r><a:rPr lang="en-US" sz="1100"{attrs}/><a:t>{escape(text)}</a:t></a:r>' for text, attrs in runs
    ) + '</a:p>'


def text_box_anchor(paragraphs: str, shape_id: int) -> etree._Element:
    return etree.fromstring(
        f'<xdr:twoCellAnchor xmlns:xdr="{DRAWING}" xmlns:a="{DML}">'
        '<xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>18</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>'
        '<xdr:to><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>23</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>'
        '<xdr:sp macro="" textlink="">'
        f'<xdr:nvSpPr><xdr:cNvPr id="{shape_id}" name="TextBox {shape_id}"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr>'
        '<xdr:spPr><a:xfrm><a:off x="0" y="3429000"/><a:ext cx="2438400" cy="952500"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>'
        '<a:ln w="9525"><a:solidFill><a:srgbClr val="7F7F7F"/></a:solidFill></a:ln></xdr:spPr>'
        '<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip" wrap="square" rtlCol="0" anchor="t"/>'
        f'<a:lstStyle/>{paragraphs}</xdr:txBody>'
        '</xdr:sp><xdr:clientData/></xdr:twoCellAnchor>'
    )


def add_text_box(pkg: Package, sheet: str, paragraphs: str) -> None:
    """Adds a text box to a sheet, in its existing drawing part when it has one."""
    drawings = pkg.targets(sheet, 'drawing') if rels_name(sheet) in pkg.parts else []
    if drawings:
        def append(root: etree._Element) -> None:
            root.append(text_box_anchor(paragraphs, 90))

        pkg.edit(drawings[0], append)
        return
    number = 1 + sum(1 for name in pkg.parts if name.startswith('xl/drawings/drawing'))
    name = f'xl/drawings/drawing{number}.xml'
    root = etree.Element(f'{{{DRAWING}}}wsDr', nsmap={'xdr': DRAWING, 'a': DML})
    root.append(text_box_anchor(paragraphs, 2))
    pkg.add(name, to_bytes(root), 'application/vnd.openxmlformats-officedocument.drawing+xml')
    rel_id = pkg.relate(sheet, REL + '/drawing', f'../drawings/drawing{number}.xml')

    def link(sheet_root: etree._Element) -> None:
        drawing = etree.Element(main_tag('drawing'), nsmap={'r': REL})
        drawing.set(f'{{{REL}}}id', rel_id)
        insert_in_sheet(sheet_root, drawing, AFTER_DRAWING)

    pkg.edit(sheet, link)


def set_app_properties(pkg: Package, values: dict[str, str]) -> None:
    def change(root: etree._Element) -> None:
        for name, value in values.items():
            element = root.find(f'{{{APP}}}{name}')
            if element is None:
                element = etree.SubElement(root, f'{{{APP}}}{name}')
            element.text = value

    pkg.edit('docProps/app.xml', change)


def drop_thumbnail(pkg: Package) -> None:
    """Removes the preview picture the python-docx and python-pptx templates carry; it is most of their size."""
    del pkg.parts['docProps/thumbnail.jpeg']

    def unlink(root: etree._Element) -> None:
        for rel in root:
            if rel.get('Type').endswith('/thumbnail'):
                root.remove(rel)

    pkg.edit('_rels/.rels', unlink)


def build_strings() -> Package:
    workbook = new_workbook()
    summary = workbook.active
    summary.title = 'Summary'
    summary['A1'] = 'Acme Pvt Ltd'
    summary['A2'] = 'Supplier: Acme Pvt Ltd (India)'
    summary['A3'] = CellRichText('Acme ', TextBlock(InlineFont(b=True), 'Pvt'), ' Ltd annual report')
    summary['A4'] = CellRichText('Prepared by ', TextBlock(InlineFont(i=True), 'Acme Pvt Ltd'))
    summary['A5'] = '  Acme Pvt Ltd  '
    summary['A6'] = 'R&D <Acme Pvt Ltd> & Sons'
    summary['A7'] = 'Acme Pvt Ltd\nHead office'
    summary['A8'] = 'Tel: 022-5550-0100'
    for row in range(1, 41):
        summary.cell(row=row, column=2, value='Client: Acme Pvt Ltd')
    summary['C1'] = 42
    summary['C2'] = '=A1&" (parent)"'
    summary['C3'] = '=IF(A1="Acme Pvt Ltd","ours","theirs")'
    choices = DataValidation(type='list', formula1='"Acme Pvt Ltd,Other Co"', allow_blank=True)
    summary.add_data_validation(choices)
    choices.add('D1')
    data = workbook.create_sheet('Data')
    data['A1'] = 'Acme Pvt Ltd'
    data['A2'] = 'Other Co'
    data['A3'] = 'carriage return'
    data['A4'] = 'escaped underscore'
    data['A5'] = '東京支店 Acme Pvt Ltd'
    data['A6'] = 'Acme Pvt Ltd 東京支店'
    data['A7'] = CellRichText('Acme Pvt Ltd ', TextBlock(InlineFont(b=True), '大阪'))
    pkg = workbook_package(workbook)
    share_strings(pkg)

    def finish_strings(table: etree._Element) -> None:
        # Excel writes a carriage return as _x000D_, and _x005F_ before text that looks like such a code.
        shared_item(table, 'carriage return')[0].text = 'Acme Pvt Ltd_x000D_\nRegistered office'
        shared_item(table, 'escaped underscore')[0].text = 'Code_x005F_x0041_ for Acme Pvt Ltd'
        # A guide ahead of the phrase, one behind it, and one on a string with formatted runs.
        add_phonetic_guide(shared_item(table, '東京支店 Acme Pvt Ltd'), 0, 2, 'トウキョウ')
        add_phonetic_guide(shared_item(table, 'Acme Pvt Ltd 東京支店'), 13, 15, 'トウキョウ')
        add_phonetic_guide(shared_item(table, 'Acme Pvt Ltd 大阪'), 13, 15, 'オオサカ')
        unused = etree.SubElement(table, main_tag('si'))
        etree.SubElement(unused, main_tag('t')).text = 'Acme Pvt Ltd (archived)'
        table.set('uniqueCount', str(len(table)))

    pkg.edit('xl/sharedStrings.xml', finish_strings)

    def cache_results(root: etree._Element) -> None:
        # openpyxl writes formulas without the result Excel stores next to each.
        results = {'C2': 'Acme Pvt Ltd (parent)', 'C3': 'ours'}
        for cell in root.iter(main_tag('c')):
            if cell.get('r') in results:
                cell.set('t', 'str')
                cell.find(main_tag('v')).text = results[cell.get('r')]

    pkg.edit(pkg.sheets()[0], cache_results)
    return pkg


INLINE_ROWS = (
    '<sheetData xmlns="{main}">'
    '<row r="1"><c r="A1" t="inlineStr"><is><t>Acme Pvt Ltd</t></is></c>'
    '<c r="B1" t="inlineStr"><is><r><rPr><b/></rPr><t xml:space="preserve">Acme </t></r>'
    '<r><t>Pvt Ltd invoice</t></r></is></c></row>'
    # Rows and cells may leave out their position; each then follows the one before it.
    '<row><c t="inlineStr"><is><t>Paid by Acme Pvt Ltd</t></is></c>'
    '<c t="inlineStr"><is><t>second</t></is></c></row>'
    '<row r="5"><c r="C5" t="inlineStr"><is><t>R&amp;D at Acme Pvt Ltd &lt;Pune&gt;</t></is></c>'
    '<c t="inlineStr"><is><t xml:space="preserve"> Acme Pvt Ltd </t></is></c></row>'
    '<row r="7"><c r="B7" t="str"><f>A1&amp;"!"</f><v>Acme Pvt Ltd!</v></c><c r="C7"><v>7</v></c>'
    '<c r="D7" t="b"><v>1</v></c><c r="E7" t="e"><v>#N/A</v></c><c r="F7" t="inlineStr"><is><t/></is></c></row>'
    '</sheetData>'
)


def build_inline() -> Package:
    workbook = new_workbook()
    workbook.active.title = 'Sheet1'
    pkg = workbook_package(workbook)

    def change(root: etree._Element) -> None:
        old = root.find(main_tag('sheetData'))
        old.addprevious(etree.fromstring(INLINE_ROWS.format(main=MAIN)))
        root.remove(old)
        root.find(main_tag('dimension')).set('ref', 'A1:F7')

    pkg.edit(pkg.sheets()[0], change)
    return pkg


def build_headers() -> Package:
    workbook = new_workbook()
    summary = workbook.active
    summary.title = 'Summary'
    # Enough rows for three printed pages, so the first-page, odd and even variants all print.
    for row in range(1, 131):
        summary.cell(row=row, column=1, value=row)
    archive = workbook.create_sheet('Archive')
    archive['A1'] = 1
    codes = workbook.create_sheet('Codes only')
    codes['A1'] = 1
    pkg = workbook_package(workbook)
    first, second, third = pkg.sheets()
    set_header_footer(
        pkg,
        first,
        {
            'oddHeader': '&L&"Arial,Bold"&12Acme Pvt Ltd&C&D&RPage &P of &N',
            'oddFooter': '&LAcme &BPvt&B Ltd&CR&&D by Acme Pvt Ltd&R&K01+000&F',
            'evenHeader': '&C&14Acme Pvt Ltd&8 2026',
            'evenFooter': '&R&KFF0000Acme Pvt Ltd&K000000 internal',
            'firstHeader': '&CAcme Pvt Ltd &A',
            'firstFooter': '&L&"-,Italic"Acme Pvt Ltd&"-,Regular" (first page)&RPage &P+1',
        },
        differentOddEven='1',
        differentFirst='1',
    )
    set_header_footer(pkg, second, {'oddHeader': etree.CDATA('&CAcme Pvt Ltd archive')})
    set_header_footer(pkg, third, {'oddHeader': '&C&P', 'oddFooter': '&C&D &T'})
    return pkg


def add_sales_table(sheet, name: str) -> None:
    sheet.append(['Acme Pvt Ltd revenue', 'Region', 'Acme Pvt Ltd'])
    sheet.append([10, 'North', 'Acme Pvt Ltd'])
    sheet.append([20, 'South', 'Acme Pvt Ltd India'])
    sheet.append([30, 'West', 'Other Co'])
    sheet['E1'] = 'Acme Pvt Ltd revenue'
    sheet['E2'] = 'Report for Acme Pvt Ltd'
    table = Table(displayName=name, ref='A1:C4')
    table.tableStyleInfo = TableStyleInfo(name='TableStyleMedium9', showRowStripes=True)
    sheet.add_table(table)


def build_table(shared: bool) -> Package:
    workbook = new_workbook()
    data = workbook.active
    data.title = 'Data'
    add_sales_table(data, 'Sales')
    costs = workbook.create_sheet('Costs')
    costs.append(['Item', 'Amount'])
    costs.append(['Acme Pvt Ltd licence', 5])
    costs.append(['Travel', 7])
    costs.append(['Acme Pvt Ltd total', '=SUBTOTAL(109,Costs[Amount])'])
    costs['D1'] = 'Costs of Acme Pvt Ltd'
    totals = Table(displayName='Costs', ref='A1:B4', totalsRowCount=1)
    totals.autoFilter = AutoFilter(ref='A1:B3')
    totals.tableColumns = [
        TableColumn(id=1, name='Item', totalsRowLabel='Acme Pvt Ltd total'),
        TableColumn(id=2, name='Amount', totalsRowFunction='sum'),
    ]
    totals.tableStyleInfo = TableStyleInfo(name='TableStyleMedium9', showRowStripes=True)
    costs.add_table(totals)
    pkg = workbook_package(workbook)
    if shared:
        share_strings(pkg)
    return pkg


def build_notes() -> Package:
    workbook = new_workbook()
    summary = workbook.active
    summary.title = 'Summary'
    summary['A1'] = 'Receivables'
    summary['B7'] = 120
    summary['C3'] = 80
    summary['D4'] = 15
    summary['E5'] = 60
    summary['B7'].comment = Comment('rich', 'Asha')
    summary['C3'].comment = Comment('Check with Acme Pvt Ltd', 'Asha')
    summary['D4'].comment = Comment(LEGACY_THREAD_TEXT, 'tc=' + THREAD_ID)
    summary['E5'].comment = Comment('split', 'Asha')
    pkg = workbook_package(workbook)
    sheet = pkg.sheets()[0]
    comments = pkg.targets(sheet, 'comments')[0]
    font = '<sz val="9"/><color indexed="81"/><rFont val="Tahoma"/><family val="2"/>'
    rich = {
        # Excel starts a note with the author's name in bold, then the text in a second run.
        'B7': f'<r><rPr><b/>{font}</rPr><t>Asha:</t></r>'
              f'<r><rPr>{font}</rPr><t xml:space="preserve">\nAcme Pvt Ltd pays in 30 days</t></r>',
        'E5': f'<r><rPr>{font}</rPr><t xml:space="preserve">Acme </t></r><r><rPr><b/>{font}</rPr><t>Pvt Ltd</t></r>'
              f'<r><rPr>{font}</rPr><t xml:space="preserve"> to confirm</t></r>',
    }

    def enrich(root: etree._Element) -> None:
        for comment in root.iter(main_tag('comment')):
            runs = rich.get(comment.get('ref'))
            if runs is None:
                continue
            comment.remove(comment.find(main_tag('text')))
            comment.append(etree.fromstring(f'<text xmlns="{MAIN}">{runs}</text>'))

    pkg.edit(comments, enrich)
    pkg.add(
        'xl/threadedComments/threadedComment1.xml',
        (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            f'<ThreadedComments xmlns="{THREADED}" xmlns:x="{MAIN}">'
            f'<threadedComment ref="D4" dT="2026-01-05T10:00:00.00" personId="{PERSON_ID}" id="{THREAD_ID}">'
            '<text>Has Acme Pvt Ltd signed?</text></threadedComment>'
            f'<threadedComment ref="D4" dT="2026-01-05T11:00:00.00" personId="{PERSON_ID}" id="{REPLY_ID}" '
            f'parentId="{THREAD_ID}"><text>Yes, Acme Pvt Ltd signed on Monday.</text></threadedComment>'
            f'<threadedComment ref="F6" dT="2026-01-06T09:00:00.00" personId="{PERSON_ID}" '
            'id="{44444444-4444-4444-4444-444444444444}"><text>@Asha Rao please call Acme Pvt Ltd</text>'
            f'<mentions><mention mentionpersonId="{PERSON_ID}" '
            'mentionId="{55555555-5555-5555-5555-555555555555}" startIndex="0" length="9"/></mentions>'
            '</threadedComment></ThreadedComments>'
        ).encode(),
        'application/vnd.ms-excel.threadedcomments+xml',
    )
    pkg.relate(
        sheet,
        'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment',
        '../threadedComments/threadedComment1.xml',
    )
    pkg.add(
        'xl/persons/person.xml',
        (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            f'<personList xmlns="{THREADED}" xmlns:x="{MAIN}">'
            f'<person displayName="Asha Rao" id="{PERSON_ID}" userId="asha@acme-pvt.example" providerId="None"/>'
            '</personList>'
        ).encode(),
        'application/vnd.ms-excel.person+xml',
    )
    pkg.relate(
        'xl/workbook.xml',
        'http://schemas.microsoft.com/office/2017/10/relationships/person',
        'persons/person.xml',
    )
    return pkg


def convert_with_libreoffice(pkg: Package) -> Package:
    """Round-trips a workbook through LibreOffice, which writes the cached values charts carry."""
    work = Path(tempfile.mkdtemp(prefix='odt-fixtures-'))
    try:
        source = work / 'in' / 'chart.xlsx'
        pkg.save(source)
        subprocess.run(
            [
                'soffice', f'-env:UserInstallation=file://{work}/profile', '--headless',
                '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', str(work / 'out'), str(source),
            ],
            check=True, capture_output=True, timeout=300,
        )
        return Package((work / 'out' / 'chart.xlsx').read_bytes())
    finally:
        shutil.rmtree(work, ignore_errors=True)


def build_drawing() -> Package:
    workbook = new_workbook()
    sales = workbook.active
    sales.title = 'Sales'
    sales.append(['Office', 'Acme Pvt Ltd revenue'])
    sales.append(['Acme Pvt Ltd North', 10])
    sales.append(['Acme Pvt Ltd South', 20])
    sales.append(['Partner offices', 30])
    chart = BarChart()
    chart.title = 'Acme Pvt Ltd sales'
    chart.add_data(Reference(sales, min_col=2, min_row=1, max_row=4), titles_from_data=True)
    chart.set_categories(Reference(sales, min_col=1, min_row=2, max_row=4))
    sales.add_chart(chart, 'D2')
    pkg = convert_with_libreoffice(workbook_package(workbook))
    add_text_box(
        pkg,
        pkg.sheets()[0],
        paragraph(('Prepared for ', ''), ('Acme Pvt Ltd', ' b="1"'))
        + paragraph(('Acme ', ''), ('Pvt Ltd', ' i="1"'), (' board copy', '')),
    )
    return pkg


def build_chartsheet() -> Package:
    """A chart on a sheet of its own: that sheet part is a chartsheet, with a page header and no cells."""
    workbook = new_workbook()
    data = workbook.active
    data.title = 'Data'
    data.append(['Region', 'Revenue'])
    data.append(['Acme Pvt Ltd North', 10])
    data.append(['South', 20])
    chart = BarChart()
    chart.title = 'Acme Pvt Ltd by region'
    chart.add_data(Reference(data, min_col=2, min_row=1, max_row=3), titles_from_data=True)
    chart.set_categories(Reference(data, min_col=1, min_row=2, max_row=3))
    workbook.create_chartsheet('Overview').add_chart(chart)
    pkg = workbook_package(workbook)
    share_strings(pkg)
    [sheet] = pkg.targets('xl/workbook.xml', 'chartsheet')
    set_header_footer(pkg, sheet, {'oddHeader': '&CAcme Pvt Ltd charts'})
    return pkg


def build_plain() -> Package:
    """One small workbook with every kind of text; the prefixed and Strict files are rewrites of it."""
    workbook = new_workbook()
    summary = workbook.active
    summary.title = 'Summary'
    summary['A1'] = 'Acme Pvt Ltd'
    summary['A2'] = CellRichText('Acme ', TextBlock(InlineFont(b=True), 'Pvt'), ' Ltd annual report')
    for column in range(1, 4):
        summary.cell(row=3, column=column, value='Client: Acme Pvt Ltd')
    summary['B1'] = 'Inline Acme Pvt Ltd'
    data = workbook.create_sheet('Data')
    data.append(['Acme Pvt Ltd revenue', 'Region'])
    data.append([10, 'Acme Pvt Ltd North'])
    data.append([20, 'South'])
    table = Table(displayName='Sales', ref='A1:B3')
    table.tableStyleInfo = TableStyleInfo(name='TableStyleMedium9', showRowStripes=True)
    data.add_table(table)
    pkg = workbook_package(workbook)
    first = pkg.sheets()[0]
    share_strings(pkg, keep_inline=frozenset({(first, 'B1')}))
    set_header_footer(
        pkg,
        first,
        {'oddHeader': '&L&"Arial,Bold"&12Acme Pvt Ltd&RPage &P', 'oddFooter': '&CR&&D by Acme Pvt Ltd'},
    )
    add_text_box(pkg, first, paragraph(('Prepared for ', ''), ('Acme Pvt Ltd', ' b="1"')))
    set_app_properties(pkg, {'Company': 'Acme Pvt Ltd'})
    return pkg


def collect_prefixes(root: etree._Element) -> dict[str, str]:
    prefixes: dict[str, str] = {}
    for element in root.iter('*'):
        for prefix, uri in element.nsmap.items():
            prefixes.setdefault(uri, prefix or '')
    return prefixes


def reserialize(data: bytes, prefix_for: dict[str, str], rename: dict[str, str]) -> bytes:
    """Writes a part again with other namespace prefixes (`prefix_for`) or namespace names (`rename`)."""
    root = etree.fromstring(data)
    prefixes = collect_prefixes(root)
    prefixes.update(prefix_for)
    declared: dict[str, str] = {}

    def name(tag: str, attribute: bool = False) -> str:
        qname = etree.QName(tag)
        if qname.namespace is None:
            return qname.localname
        if qname.namespace == XML:
            return 'xml:' + qname.localname
        prefix = prefixes[qname.namespace]
        if attribute and not prefix:
            raise ValueError(f'attribute {tag} needs a prefix')
        declared[rename.get(qname.namespace, qname.namespace)] = prefix
        return f'{prefix}:{qname.localname}' if prefix else qname.localname

    def write(element: etree._Element, out: list[str]) -> None:
        tag = name(element.tag)
        out.append('<' + tag)
        if element is root:
            out.append('')
        for key, value in element.attrib.items():
            out.append(f' {name(key, True)}={quoteattr(value)}')
        if len(element) == 0 and not element.text:
            out.append('/>')
            return
        out.append('>')
        if element.text:
            out.append(escape(element.text))
        for child in element:
            write(child, out)
            if child.tail:
                out.append(escape(child.tail))
        out.append(f'</{tag}>')

    pieces: list[str] = []
    write(root, pieces)
    if len(set(declared.values())) != len(declared):
        raise ValueError(f'prefix used for two namespaces: {declared}')
    pieces[1] = ''.join(
        f' xmlns:{prefix}="{uri}"' if prefix else f' xmlns="{uri}"' for uri, prefix in declared.items()
    )
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + ''.join(pieces)).encode()


def build_prefixed() -> Package:
    """Every SpreadsheetML element carries an x: prefix, as files written with the Open XML SDK do."""
    pkg = build_plain()
    for name, data in pkg.parts.items():
        if name.endswith('.xml') and etree.QName(etree.fromstring(data)).namespace == MAIN:
            pkg.parts[name] = reserialize(data, {MAIN: 'x'}, {})
    return pkg


def strict_relationship_type(rel_type: str) -> str:
    if not rel_type.startswith(REL + '/'):
        return rel_type
    tail = rel_type[len(REL) + 1:]
    return STRICT[REL] + '/' + STRICT_REL_NAMES.get(tail, tail)


def build_strict() -> Package:
    """The ISO "Strict" flavour: other namespace names and relationship types, same structure."""
    pkg = build_plain()
    for name, data in pkg.parts.items():
        if name.endswith('.rels'):
            root = etree.fromstring(data)
            for rel in root:
                rel.set('Type', strict_relationship_type(rel.get('Type')))
            pkg.parts[name] = to_bytes(root)
        elif name.endswith('.xml') and name != '[Content_Types].xml':
            pkg.parts[name] = reserialize(data, {}, STRICT)
    pkg.edit('xl/workbook.xml', lambda root: root.set('conformance', 'strict'))
    return pkg


def add_custom_xml(pkg: Package, owner: str, number: int, item: str, schema: str) -> None:
    """Attaches a custom XML data item and its properties part to the main document part."""
    declaration = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n'
    pkg.add(f'customXml/item{number}.xml', (declaration + item).encode())
    pkg.add(
        f'customXml/itemProps{number}.xml',
        (
            declaration
            + '<ds:datastoreItem ds:itemID="{55AF091B-3C7A-41E3-B477-F2FDAA23CFDA}" '
            'xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml">'
            f'<ds:schemaRefs><ds:schemaRef ds:uri="{schema}"/></ds:schemaRefs></ds:datastoreItem>'
        ).encode(),
        'application/vnd.openxmlformats-officedocument.customXmlProperties+xml',
    )
    depth = owner.count('/')
    pkg.relate(owner, REL + '/customXml', '../' * depth + f'customXml/item{number}.xml')
    pkg.relate(f'customXml/item{number}.xml', REL + '/customXmlProps', f'itemProps{number}.xml')


def build_properties_workbook() -> Package:
    workbook = new_workbook()
    links = workbook.active
    # app.xml lists the sheet names; that copy must stay in step with the tab, so it is never edited.
    links.title = 'Acme Pvt Ltd'
    links['A1'] = 'Website'
    links['A1'].hyperlink = 'https://www.acme-pvt.example/about?team=Acme Pvt Ltd&ref=1'
    links['A2'] = 'Mail'
    links['A2'].hyperlink = 'mailto:info@acme-pvt.example'
    other = workbook.create_sheet('Other')
    other['A1'] = 'Back'
    # A link inside the workbook names the tab; it lives in the sheet, not in a relationship.
    other['A1'].hyperlink = Hyperlink(ref='A1', location="'Acme Pvt Ltd'!A1")
    props = workbook.properties
    props.title = 'Acme Pvt Ltd budget'
    props.subject = 'Budget of Acme Pvt Ltd'
    props.creator = 'Acme Pvt Ltd'
    props.keywords = 'Acme Pvt Ltd, budget'
    props.description = 'Prepared by Acme Pvt Ltd finance'
    props.lastModifiedBy = 'Acme Pvt Ltd IT'
    props.category = 'Acme Pvt Ltd reports'
    props.contentStatus = 'Acme Pvt Ltd draft'
    workbook.custom_doc_props.append(StringProperty(name='Client', value='Acme Pvt Ltd'))
    workbook.custom_doc_props.append(StringProperty(name='Acme Pvt Ltd code', value='AC-7'))
    workbook.custom_doc_props.append(IntProperty(name='Version', value=3))
    pkg = workbook_package(workbook)

    def describe(root: etree._Element) -> None:
        titles = etree.SubElement(root, f'{{{APP}}}TitlesOfParts')
        vector = etree.SubElement(titles, f'{{{VT}}}vector', size='2', baseType='lpstr', nsmap={'vt': VT})
        etree.SubElement(vector, f'{{{VT}}}lpstr').text = 'Acme Pvt Ltd'
        etree.SubElement(vector, f'{{{VT}}}lpstr').text = 'Other'
        etree.SubElement(root, f'{{{APP}}}Manager').text = 'R. Rao, Acme Pvt Ltd'
        etree.SubElement(root, f'{{{APP}}}Company').text = 'Acme Pvt Ltd'
        etree.SubElement(root, f'{{{APP}}}HyperlinkBase').text = 'https://www.acme-pvt.example/Acme Pvt Ltd/'

    pkg.edit('docProps/app.xml', describe)
    column = 'xmlns="5f3c4a2e-0d0b-4c55-9a53-2f6f5f1d8a10"'
    add_custom_xml(
        pkg,
        'xl/workbook.xml',
        1,
        '<p:properties xmlns:p="http://schemas.microsoft.com/office/2006/metadata/properties" '
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><documentManagement>'
        f'<Client_x0020_Name {column}>Acme Pvt Ltd</Client_x0020_Name>'
        f'<Region {column}>West</Region><Reviewed xsi:nil="true" {column}/>'
        '</documentManagement></p:properties>',
        'http://schemas.microsoft.com/office/2006/metadata/properties',
    )
    return pkg


def build_properties_document() -> Package:
    document = Document()
    document.add_heading('Annual review', 0)
    body = document.add_paragraph('See the ')
    rel_id = document.part.relate_to(
        'https://www.acme-pvt.example/reports/Acme%20Pvt%20Ltd.pdf', RELATIONSHIP_TYPE.HYPERLINK, is_external=True,
    )
    link = OxmlElement('w:hyperlink')
    link.set(qn('r:id'), rel_id)
    run = OxmlElement('w:r')
    text = OxmlElement('w:t')
    text.text = 'full report'
    run.append(text)
    link.append(run)
    body._p.append(link)
    props = document.core_properties
    props.title = 'Acme Pvt Ltd annual review'
    props.subject = 'Review of Acme Pvt Ltd'
    props.author = 'Acme Pvt Ltd'
    props.keywords = 'Acme Pvt Ltd, review'
    props.comments = 'Prepared by Acme Pvt Ltd'
    props.last_modified_by = 'Acme Pvt Ltd IT'
    props.category = 'Acme Pvt Ltd reports'
    props.created = STAMP
    props.modified = STAMP
    props.last_printed = STAMP
    pkg = Package.from_saver(document.save)
    add_custom_xml(
        pkg,
        'word/document.xml',
        9,
        # Word binds the cover page's address, phone and e-mail fields to this item.
        '<CoverPageProperties xmlns="http://schemas.microsoft.com/office/2006/coverPageProps">'
        '<PublishDate>2026-01-05T00:00:00</PublishDate><Abstract>Annual review of Acme Pvt Ltd.</Abstract>'
        '<CompanyAddress>Acme Pvt Ltd, 12 MG Road, Pune</CompanyAddress><CompanyPhone>022-5550-0100</CompanyPhone>'
        '<CompanyFax/><CompanyEmail>info@acme-pvt.example</CompanyEmail></CoverPageProperties>',
        'http://schemas.microsoft.com/office/2006/coverPageProps',
    )
    # A template path is an external target too, but not a hyperlink: it must never be rewritten.
    pkg.relate(
        'word/settings.xml',
        REL + '/attachedTemplate',
        'file://files.acme-pvt.example/templates/Acme Pvt Ltd.dotx',
        external=True,
    )
    set_app_properties(pkg, {'Company': 'Acme Pvt Ltd', 'Manager': 'R. Rao, Acme Pvt Ltd'})
    drop_thumbnail(pkg)
    return pkg


def build_properties_presentation() -> Package:
    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[5])
    slide.shapes.title.text = 'Quarterly update'
    box = slide.shapes.add_textbox(Inches(1), Inches(2), Inches(6), Inches(1))
    run = box.text_frame.paragraphs[0].add_run()
    run.text = 'Company site'
    run.hyperlink.address = 'https://www.acme-pvt.example/investors'
    props = presentation.core_properties
    props.title = 'Acme Pvt Ltd quarterly update'
    props.author = 'Acme Pvt Ltd'
    props.subject = 'Results of Acme Pvt Ltd'
    props.keywords = 'Acme Pvt Ltd'
    props.comments = 'Deck by Acme Pvt Ltd'
    props.last_modified_by = 'Acme Pvt Ltd IT'
    props.category = 'Acme Pvt Ltd decks'
    props.created = STAMP
    props.modified = STAMP
    props.last_printed = STAMP
    pkg = Package.from_saver(presentation.save)
    set_app_properties(pkg, {'Manager': 'R. Rao, Acme Pvt Ltd'})
    drop_thumbnail(pkg)
    # XML allows apostrophes around an attribute value; python-pptx only ever writes double quotes.
    rels = 'ppt/slides/_rels/slide1.xml.rels'
    target = b'https://www.acme-pvt.example/investors'
    if b'"' + target + b'"' not in pkg.parts[rels]:
        raise ValueError('the slide has no hyperlink relationship to requote')
    pkg.parts[rels] = pkg.parts[rels].replace(b'"' + target + b'"', b"'" + target + b"'")
    return pkg


def main() -> None:
    output = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else DEFAULT_OUTPUT
    excel = {
        'strings.xlsx': build_strings,
        'inline.xlsx': build_inline,
        'headers.xlsx': build_headers,
        'table.xlsx': lambda: build_table(shared=True),
        'table-inline.xlsx': lambda: build_table(shared=False),
        'notes.xlsx': build_notes,
        'drawing.xlsx': build_drawing,
        'chartsheet.xlsx': build_chartsheet,
        'plain.xlsx': build_plain,
        'prefixed.xlsx': build_prefixed,
        'strict.xlsx': build_strict,
    }
    common = {
        'properties-workbook.xlsx': build_properties_workbook,
        'properties-document.docx': build_properties_document,
        'properties-deck.pptx': build_properties_presentation,
    }
    for folder, builders in (('excel', excel), ('common', common)):
        for name, build in builders.items():
            path = output / folder / name
            build().save(path)
            print(f'{folder}/{name}: {path.stat().st_size} bytes')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Reads Office files with tools that are not this engine, for the oracle tests.

    .venv/bin/python packages/replace/tests/excel/oracle.py <work-folder> <file>...

Prints one JSON object keyed by file name. For every file: the parts xmllint rejects, what
openpyxl (or python-docx, python-pptx) reads from it, and what LibreOffice makes of it: one CSV per
sheet for workbooks, and the text and document information of a PDF export.
"""
from __future__ import annotations

import json
import subprocess
import sys
import zipfile
from pathlib import Path

from docx import Document
from lxml import etree
from openpyxl import load_workbook
from pptx import Presentation

CSV_ALL_SHEETS = 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1'
CORE = ('title', 'subject', 'author', 'keywords', 'comments', 'last_modified_by', 'category')


def rejected_parts(path: Path, work: Path) -> list[str]:
    """Names of the XML parts that are not well-formed, with xmllint's reason."""
    folder = work / 'parts' / path.name
    names = []
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if name.endswith(('.xml', '.rels', '.vml')):
                archive.extract(name, folder)
                names.append(name)
    result = subprocess.run(
        ['xmllint', '--noout', *names], cwd=folder, capture_output=True, text=True, check=False,
    )
    return [line for line in result.stderr.splitlines() if 'error' in line]


def read_workbook(path: Path) -> dict:
    workbook = load_workbook(path)
    sheets = {}
    for sheet in workbook.worksheets:
        cells, notes, links = {}, {}, {}
        for row in sheet.iter_rows():
            for cell in row:
                if cell.value is not None:
                    cells[cell.coordinate] = cell.value
                if cell.comment is not None:
                    notes[cell.coordinate] = cell.comment.text
                if cell.hyperlink is not None and cell.hyperlink.target:
                    links[cell.coordinate] = cell.hyperlink.target
        tables = {
            table.name: {'ref': table.ref, 'columns': [column.name for column in table.tableColumns]}
            for table in sheet.tables.values()
        }
        sheets[sheet.title] = {'cells': cells, 'notes': notes, 'links': links, 'tables': tables}
    props = workbook.properties
    return {
        'sheets': sheets,
        'properties': {
            'title': props.title, 'subject': props.subject, 'author': props.creator,
            'keywords': props.keywords, 'comments': props.description,
            'last_modified_by': props.lastModifiedBy, 'category': props.category,
        },
        'custom': {prop.name: prop.value for prop in workbook.custom_doc_props.props},
    }


def read_opc(package, core) -> dict:
    links = sorted(
        rel.target_ref for part in package.iter_parts() for rel in part.rels.values() if rel.is_external
    )
    return {'properties': {name: getattr(core, name) for name in CORE}, 'links': links}


def read_model(path: Path) -> dict:
    try:
        if path.suffix == '.xlsx':
            return read_workbook(path)
        if path.suffix == '.docx':
            document = Document(str(path))
            return read_opc(document.part.package, document.core_properties)
        presentation = Presentation(str(path))
        return read_opc(presentation.part.package, presentation.core_properties)
    except Exception as error:  # the test decides whether a reader failing is acceptable
        return {'error': f'{type(error).__name__}: {error}'}


def sheet_names(path: Path) -> list[str]:
    """Sheet names read from the XML, so that this also works where openpyxl cannot load the file."""
    with zipfile.ZipFile(path) as archive:
        workbook = etree.fromstring(archive.read('xl/workbook.xml'))
    return [el.get('name') for el in workbook.iter('*') if etree.QName(el).localname == 'sheet']


def soffice(work: Path, target: str, folder: Path, files: list[Path]) -> None:
    subprocess.run(
        [
            'soffice', f'-env:UserInstallation=file://{work.resolve()}/profile', '--headless',
            '--convert-to', target, '--outdir', str(folder), *map(str, files),
        ],
        check=True, capture_output=True, timeout=600,
    )


def pdf_facts(pdf: Path) -> dict:
    text = subprocess.run(['pdftotext', '-layout', str(pdf), '-'], capture_output=True, text=True, check=True)
    info = subprocess.run(['pdfinfo', str(pdf)], capture_output=True, text=True, check=True)
    fields = dict(line.split(':', 1) for line in info.stdout.splitlines() if ':' in line)
    return {'text': text.stdout, 'info': {key: value.strip() for key, value in fields.items()}}


def main() -> None:
    work = Path(sys.argv[1])
    files = [Path(name) for name in sys.argv[2:]]
    report = {path.name: {'rejected': rejected_parts(path, work), 'model': read_model(path)} for path in files}
    workbooks = [path for path in files if path.suffix == '.xlsx']
    soffice(work, 'pdf', work / 'pdf', files)
    if workbooks:
        soffice(work, CSV_ALL_SHEETS, work / 'csv', workbooks)
    for path in files:
        entry = report[path.name]
        pdf = work / 'pdf' / (path.stem + '.pdf')
        entry['pdf'] = pdf_facts(pdf) if pdf.exists() else None
        entry['csv'] = {}
        for sheet in sheet_names(path) if path in workbooks else []:
            csv = work / 'csv' / f'{path.stem}-{sheet}.csv'
            entry['csv'][sheet] = csv.read_text(encoding='utf-8') if csv.exists() else None
    json.dump(report, sys.stdout, ensure_ascii=False, default=str)


if __name__ == '__main__':
    main()

"""What independent readers find in the non-mail files this package writes.

    file-oracle.py unzip FILE FOLDER   extract with zipfile; print the entries as JSON
    file-oracle.py xlsx FILE           the first sheet's cells as openpyxl reads them
    file-oracle.py csv FILE            the rows as the csv module reads them
    file-oracle.py pdf FILE            page count and text as pypdf reads them

Used only by the tests. Nothing here is part of the product.
"""

import csv
import datetime
import json
import sys
import zipfile


def unzip(path, folder):
    with zipfile.ZipFile(path) as archive:
        broken = archive.testzip()
        if broken is not None:
            raise SystemExit(f"bad CRC in {broken}")
        archive.extractall(folder)
        return [
            {
                "name": info.filename,
                "size": info.file_size,
                "modified": list(info.date_time),
                "compressed": info.compress_type != zipfile.ZIP_STORED,
            }
            for info in archive.infolist()
        ]


def xlsx(path):
    import openpyxl

    sheet = openpyxl.load_workbook(path).worksheets[0]
    rows = []
    for row in sheet.iter_rows():
        cells = []
        for cell in row:
            value = cell.value
            if isinstance(value, (datetime.datetime, datetime.date)):
                value = value.isoformat()
            cells.append({"value": value, "type": cell.data_type})
        rows.append(cells)
    return {"name": sheet.title, "rows": rows}


def read_csv(path):
    with open(path, newline="", encoding="utf-8-sig") as file:
        return list(csv.reader(file))


def pdf(path):
    import pypdf

    reader = pypdf.PdfReader(path, strict=True)
    return {"pages": len(reader.pages), "text": "\n".join(page.extract_text() for page in reader.pages)}


def main():
    mode = sys.argv[1]
    if mode == "unzip":
        out = unzip(sys.argv[2], sys.argv[3])
    elif mode == "xlsx":
        out = xlsx(sys.argv[2])
    elif mode == "csv":
        out = read_csv(sys.argv[2])
    elif mode == "pdf":
        out = pdf(sys.argv[2])
    else:
        raise SystemExit(f"unknown mode {mode}")
    json.dump(out, sys.stdout)


main()

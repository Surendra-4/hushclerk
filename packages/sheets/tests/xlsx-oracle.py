#!/usr/bin/env python3
"""Describes spreadsheets as JSON on stdout, using readers independent of this library.

    python xlsx-oracle.py cells WORKBOOK   what openpyxl loads: for every sheet its name, frozen
                                           pane and column widths, and for every cell its value,
                                           type, number format and whether its font is bold
    python xlsx-oracle.py csv FILE...      the rows of each CSV file as Python's csv module reads them
"""

import csv
import datetime
import json
import sys

import openpyxl


def plain(value):
    if isinstance(value, (datetime.datetime, datetime.date, datetime.time)):
        return value.isoformat()
    return value


def cells(path):
    sheets = []
    for sheet in openpyxl.load_workbook(path).worksheets:
        sheets.append({
            "name": sheet.title,
            "frozen": sheet.freeze_panes,
            "widths": {letter: column.width for letter, column in sheet.column_dimensions.items()},
            "rows": [
                [
                    {
                        "value": plain(cell.value),
                        # s: text, n: number, b: boolean, d: date
                        "type": cell.data_type,
                        "format": cell.number_format,
                        "bold": bool(cell.font.b),
                    }
                    for cell in row
                ]
                for row in sheet.iter_rows()
            ],
        })
    return sheets


def csv_rows(paths):
    rows = {}
    for path in paths:
        with open(path, newline="", encoding="utf-8") as source:
            rows[path] = list(csv.reader(source))
    return rows


def main(command, arguments):
    result = cells(arguments[0]) if command == "cells" else csv_rows(arguments)
    json.dump(result, sys.stdout)


main(sys.argv[1], sys.argv[2:])

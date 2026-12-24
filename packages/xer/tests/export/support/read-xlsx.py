#!/usr/bin/env python3
"""Prints a workbook as openpyxl loads it, as JSON: for every sheet its name and, for every cell,
its value (dates as ISO 8601 text), its type (s text, n number, b boolean, d date) and its number
format.

    python read-xlsx.py WORKBOOK
"""

import datetime
import json
import sys

import openpyxl


def plain(value):
    if isinstance(value, (datetime.datetime, datetime.date, datetime.time)):
        return value.isoformat()
    return value


def main(path):
    sheets = []
    for sheet in openpyxl.load_workbook(path).worksheets:
        sheets.append({
            "name": sheet.title,
            "rows": [
                [{"value": plain(cell.value), "type": cell.data_type, "format": cell.number_format} for cell in row]
                for row in sheet.iter_rows()
            ],
        })
    json.dump(sheets, sys.stdout)


main(sys.argv[1])

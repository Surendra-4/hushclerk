#!/usr/bin/env bash
# Makes the fixtures of tests/regress that have to be real files of another format: a document
# and a workbook in the old binary formats, as LibreOffice saves them, and a document encrypted
# with a password. (An old presentation is left out: LibreOffice writes none under 450 kB.)
# Run it on the server, from anywhere; the files land in tests/fixtures/regress/.
#
#   scripts/corpus/make-regress-fixtures.sh
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
PACKAGE=$(cd "$HERE/../.." && pwd)
PYTHON=$(cd "$PACKAGE/../.." && pwd)/.venv/bin/python
OUT=$PACKAGE/tests/fixtures/regress
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$OUT"

# The smallest document and workbook that LibreOffice opens: saved in the old formats they stay small.
"$PYTHON" -I - "$WORK" <<'PYTHON'
import sys
import zipfile

from msoffcrypto.format.ooxml import OOXMLFile

folder = sys.argv[1]
PACKAGE_RELS = (
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" '
    'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="{}"/></Relationships>'
)
TYPES = (
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    '<Default Extension="xml" ContentType="application/xml"/>{}</Types>'
)


def package(name, main, parts):
    with zipfile.ZipFile(f"{folder}/{name}", "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", TYPES.format(parts.pop("types")))
        archive.writestr("_rels/.rels", PACKAGE_RELS.format(main))
        for part, content in parts.items():
            archive.writestr(part, content)


package(
    "plain.docx",
    "word/document.xml",
    {
        "types": '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
        "word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
        "<w:p><w:r><w:t>Write to Acme Pvt Ltd for a quote.</w:t></w:r></w:p></w:body></w:document>",
    },
)
package(
    "plain.xlsx",
    "xl/workbook.xml",
    {
        "types": '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
        "xl/workbook.xml": '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml": '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
        '<row r="1"><c r="A1" t="inlineStr"><is><t>Acme Pvt Ltd</t></is></c></row></sheetData></worksheet>',
    },
)
with open(f"{folder}/plain.docx", "rb") as plain, open(f"{folder}/encrypted.docx", "wb") as locked:
    OOXMLFile(plain).encrypt("secret", locked)
PYTHON

# One LibreOffice at a time, with a profile of its own.
for pair in docx:doc xlsx:xls; do
  soffice "-env:UserInstallation=file://$WORK/profile" --headless --convert-to "${pair#*:}" --outdir "$WORK" "$WORK/plain.${pair%:*}" >/dev/null 2>&1
done

cp "$WORK/plain.doc" "$OUT/old-word.doc"
cp "$WORK/plain.xls" "$OUT/old-excel.xls"
cp "$WORK/encrypted.docx" "$OUT/encrypted.docx"
ls -l "$OUT"

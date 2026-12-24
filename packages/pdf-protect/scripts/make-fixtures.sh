#!/bin/bash
# Rebuilds the fixture PDFs from each producer. Run on the dev server, which has the project venv,
# LibreOffice, qpdf and Playwright's Chromium:
#   bash packages/pdf-protect/scripts/make-fixtures.sh [output-dir]
# The output defaults to tests/fixtures. On the shared server write to .tmp/fixtures and pull that
# back instead: a sync from the Mac deletes server-only files outside .tmp.
set -euo pipefail
cd "$(dirname "$0")/.."

out=${1:-tests/fixtures}
work=.tmp/fixture-sources
python=../../.venv/bin/python
chromium=$(ls "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux64/chrome | tail -1)
# LibreOffice blocks or fails silently when two runs share a profile.
office=(soffice "-env:UserInstallation=file:///tmp/odt-lo-pdf-protect-$$" --headless)
pdfa='pdf:writer_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"2"},"UseTaggedPDF":{"type":"boolean","value":"true"}}'

rm -rf "$work"
"$python" scripts/make-fixtures.py fixtures "$out" "$work"

"${office[@]}" --convert-to pdf --outdir "$work" "$work/statement.docx" >/dev/null
mv "$work/statement.pdf" "$out/libreoffice.pdf"
"${office[@]}" --convert-to "$pdfa" --outdir "$work" "$work/statement.docx" >/dev/null
mv "$work/statement.pdf" "$out/libreoffice-pdfa.pdf"

"$chromium" --headless --no-sandbox --disable-gpu --no-pdf-header-footer \
  --print-to-pdf="$out/chromium.pdf" "file://$PWD/$work/payslip.html" 2>/dev/null

node scripts/make-pdf-lib-fixture.mjs "$out/pdf-lib.pdf" "$out/pdf-lib-plain.pdf"

qpdf --linearize "$out/reportlab.pdf" "$out/qpdf-linearized.pdf"
qpdf --object-streams=generate "$out/form-outlines.pdf" "$out/qpdf-object-streams.pdf"
qpdf --linearize --object-streams=generate "$out/form-outlines.pdf" "$out/qpdf-linearized-object-streams.pdf"
qpdf --force-version=2.0 "$out/form-outlines.pdf" "$out/qpdf-version-2.pdf"

qpdf --encrypt reader owner 256 -- "$out/form-outlines.pdf" "$out/encrypted-aes-256.pdf"
qpdf --object-streams=generate --encrypt reader owner 128 --use-aes=y -- \
  "$out/form-outlines.pdf" "$out/encrypted-aes-128-object-streams.pdf"
# RC4 with an empty user password: opens without a prompt, but is encrypted all the same.
qpdf --allow-weak-crypto --encrypt '' owner 40 -- "$out/form-outlines.pdf" "$out/encrypted-rc4-no-prompt.pdf"

rm -rf "/tmp/odt-lo-pdf-protect-$$"
ls -l "$out"

#!/usr/bin/env bash
# Downloads the real-world corpus the harness in this folder runs on: Word, PowerPoint and Excel
# files written by many producers over twenty years, some of them deliberately damaged or encrypted.
#
#   scripts/corpus/fetch.sh [source ...]      no argument: every source
#
# The files go to packages/replace/corpus/real/<source>/, which is never committed, and each one
# is listed in corpus/real/MANIFEST.tsv (sha256, bytes, source, path or URL). A file whose content
# another source already brought is skipped. A source that cannot be reached is reported and left
# out; the run carries on. This script is the only thing in the package that uses the network.
#
# Sources, with the licence of the repository or dataset each comes from:
#
#   poi            Apache POI test data. Apache-2.0. Files saved by Office 2007 to 2019, by
#                  OpenOffice, Google and report generators, plus files made awkward on purpose.
#   libreoffice    LibreOffice core, the documents under */qa/. MPL-2.0. Mostly attachments of bug
#                  reports: whatever real producer wrote a file that LibreOffice once misread.
#   tika           Apache Tika test documents. Apache-2.0.
#   python-docx    python-docx test files. MIT.
#   python-pptx    python-pptx test files. MIT.
#   openpyxl       openpyxl test data. MIT.
#   docx4j         docx4j sample documents. Apache-2.0.
#   open-xml-sdk   Open XML SDK test assets, written by Microsoft's own tooling. MIT.
#   xlsxwriter     XlsxWriter comparison files, each saved by Excel. BSD-2-Clause.
#   closedxml      ClosedXML test workbooks. MIT.
#   exceljs        ExcelJS test workbooks. MIT.
#   calamine       calamine test workbooks. MIT.
#   shapecrawler   ShapeCrawler test presentations. MIT.
#   docxtemplater  docxtemplater example templates. MIT.
#   mammoth        mammoth.js test documents. BSD-2-Clause.
#   pandoc         pandoc test documents, some written by Word and some by pandoc. GPL-2.0-or-later;
#                  used as test input only.
#   format-corpus  Open Preservation Foundation format corpus. CC0 and CC-BY, per folder.
#   docx-corpus    Word documents from the public web that the docx-corpus project classified as
#                  government documents (docxcorp.us; index under ODC-BY).
#   zenodo         Presentations published on Zenodo under open licences, among them the UK Open
#                  Government Licence and the French Etalab licence (dataset Forceless/Zenodo10K).
#   data-gov-au    Spreadsheets, documents and presentations Australian government bodies publish
#                  on data.gov.au. Mostly CC-BY.
#   gov-direct     A few files straight from the US Census Bureau, NIST and the United Nations.
set -u

HERE=$(cd "$(dirname "$0")" && pwd)
DEST=$(cd "$HERE/../.." && pwd)/corpus/real
CACHE=$DEST/.cache
MANIFEST=$DEST/MANIFEST.tsv
MAX_BYTES=$((80 * 1024 * 1024))
AGENT='corpus-fetch'

mkdir -p "$CACHE"
touch "$MANIFEST"

is_office() {
  case "${1,,}" in
    *.docx | *.docm | *.dotx | *.dotm | *.pptx | *.pptm | *.ppsx | *.ppsm | *.potx | *.potm | *.xlsx | *.xlsm | *.xltx | *.xltm) return 0 ;;
  esac
  return 1
}

# keep <source> <file> <name under the source> <path or URL for the manifest>
keep() {
  local sum size
  sum=$(sha256sum "$2" | cut -c1-64)
  if grep -q "^$sum" "$MANIFEST"; then return; fi
  size=$(stat -c %s "$2")
  mkdir -p "$(dirname "$DEST/$1/$3")"
  cp "$2" "$DEST/$1/$3"
  printf '%s\t%s\t%s\t%s\n' "$sum" "$size" "$1" "$4" >>"$MANIFEST"
}

tally() {
  awk -F '\t' -v source="$1" '$3 == source' "$MANIFEST" | wc -l
}

# Every Office file in a directory tree, under the paths it has there.
collect() {
  local source=$1 root=$2 file
  while IFS= read -r -d '' file; do
    if is_office "$file"; then keep "$source" "$file" "${file#"$root"/}" "${file#"$root"/}"; fi
  done < <(find "$root" -type f -size "-${MAX_BYTES}c" -not -path '*/.git/*' -print0 | sort -z)
  echo "$source: $(tally "$source") files"
}

# A blobless clone that checks out nothing but Office files, wherever the repository keeps them.
from_git() {
  local source=$1 url=$2 dir=$CACHE/$1
  rm -rf "$dir"
  git clone --quiet --depth 1 --filter=blob:none --no-checkout "$url" "$dir" || { echo "$source: clone failed"; return; }
  git -C "$dir" sparse-checkout set --no-cone \
    '*.[dD][oO][cCtT][xXmM]' '*.[pP][pP][tTsS][xXmM]' '*.[pP][oO][tT][xXmM]' '*.[xX][lL][sStT][xXmM]'
  git -C "$dir" checkout --quiet || { echo "$source: checkout failed"; return; }
  collect "$source" "$dir"
  rm -rf "$dir"
}

from_tarball() {
  local source=$1 url=$2 dir=$CACHE/$1
  rm -rf "$dir" && mkdir -p "$dir"
  curl -fsSL -A "$AGENT" --max-time 600 "$url" | tar -xz -C "$dir" || { echo "$source: download failed"; return; }
  collect "$source" "$dir"
  rm -rf "$dir"
}

# Reads URLs from stdin and keeps each one that downloads and is no larger than the limit.
from_urls() {
  local source=$1 url name tmp=$CACHE/download n=0
  while IFS= read -r url; do
    [ -n "$url" ] || continue
    # The name on disk is the last path segment, made safe; the manifest keeps the whole URL.
    name=$(printf '%s' "${url##*/}" | sed 's/[?#].*//; s/%20/_/g; s/[^A-Za-z0-9._-]/_/g' | tail -c 120)
    is_office "$name" || continue
    if curl -fsSL -A "$AGENT" --max-time 180 --max-filesize "$MAX_BYTES" -o "$tmp" "$url"; then
      n=$((n + 1))
      keep "$source" "$tmp" "$(printf '%04d' "$n")-$name" "$url"
    else
      echo "$source: could not download $url"
    fi
    rm -f "$tmp"
    # Unhurried: these are other people's servers, and some answer a burst with "too many requests".
    sleep 1
  done
  echo "$source: $(tally "$source") files"
}

docx_corpus_urls() {
  local type lang
  for lang in en fr de es hi zh ja ru ar; do
    for type in forms legal reports policies correspondence administrative technical; do
      curl -fsSL -A "$AGENT" --max-time 120 "https://api.docxcorp.us/manifest?topic=government&lang=$lang&type=$type" 2>/dev/null | head -n 8
    done
  done
}

# Up to `count` files of at most `bytes` from one licence folder of the Zenodo dataset.
zenodo_urls() {
  local folder=$1 count=$2 bytes=$3
  curl -fsSL -A "$AGENT" --max-time 120 "https://huggingface.co/api/datasets/Forceless/Zenodo10K/tree/main/pptx/$folder?recursive=true" |
    jq -r --argjson max "$bytes" '.[] | select(.type == "file" and .size <= $max) | .path | @uri' |
    head -n "$count" | sed 's|%2F|/|g; s|^|https://huggingface.co/datasets/Forceless/Zenodo10K/resolve/main/|'
}

data_gov_au_urls() {
  local format=$1 count=$2 bytes=$3
  curl -fsSL -A "$AGENT" --max-time 120 "https://data.gov.au/data/api/3/action/resource_search?query=format:$format&limit=$count" |
    jq -r --argjson max "$bytes" '.result.results[] | select(((.size // 0) | tonumber) <= $max) | .url'
}

gov_direct_urls() {
  cat <<'URLS'
https://www2.census.gov/programs-surveys/popest/tables/2020-2023/state/totals/NST-EST2023-POP.xlsx
https://www2.census.gov/programs-surveys/popest/tables/2020-2023/counties/totals/co-est2023-pop.xlsx
https://csrc.nist.gov/files/pubs/sp/800/53/r5/upd1/final/docs/sp800-53r5-control-catalog.xlsx
https://csrc.nist.gov/files/pubs/sp/800/53/b/upd1/final/docs/sp800-53b-control-baselines.xlsx
https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)/EXCEL_FILES/1_General/WPP2024_GEN_F01_DEMOGRAPHIC_INDICATORS_COMPACT.xlsx
URLS
}

run() {
  case "$1" in
    poi) from_git poi https://github.com/apache/poi.git ;;
    libreoffice) from_git libreoffice https://github.com/LibreOffice/core.git ;;
    tika) from_git tika https://github.com/apache/tika.git ;;
    python-docx) from_git python-docx https://github.com/python-openxml/python-docx.git ;;
    python-pptx) from_git python-pptx https://github.com/scanny/python-pptx.git ;;
    openpyxl) from_tarball openpyxl https://foss.heptapod.net/openpyxl/openpyxl/-/archive/branch/3.1/openpyxl-branch-3.1.tar.gz ;;
    docx4j) from_git docx4j https://github.com/plutext/docx4j.git ;;
    open-xml-sdk) from_git open-xml-sdk https://github.com/dotnet/Open-XML-SDK.git ;;
    xlsxwriter) from_git xlsxwriter https://github.com/jmcnamara/XlsxWriter.git ;;
    closedxml) from_git closedxml https://github.com/ClosedXML/ClosedXML.git ;;
    exceljs) from_git exceljs https://github.com/exceljs/exceljs.git ;;
    calamine) from_git calamine https://github.com/tafia/calamine.git ;;
    shapecrawler) from_git shapecrawler https://github.com/ShapeCrawler/ShapeCrawler.git ;;
    docxtemplater) from_git docxtemplater https://github.com/open-xml-templating/docxtemplater.git ;;
    mammoth) from_git mammoth https://github.com/mwilliamson/mammoth.js.git ;;
    pandoc) from_git pandoc https://github.com/jgm/pandoc.git ;;
    format-corpus) from_git format-corpus https://github.com/openpreserve/format-corpus.git ;;
    docx-corpus) docx_corpus_urls | from_urls docx-corpus ;;
    zenodo)
      {
        zenodo_urls ogl-uk-3.0 40 12000000
        zenodo_urls etalab-2.0 20 12000000
        zenodo_urls cc-zero 60 8000000
        zenodo_urls cc-by-4.0 120 6000000
      } | from_urls zenodo
      ;;
    data-gov-au)
      {
        data_gov_au_urls XLSX 220 8000000
        data_gov_au_urls DOCX 120 8000000
        data_gov_au_urls PPTX 60 12000000
      } | from_urls data-gov-au
      ;;
    gov-direct) gov_direct_urls | from_urls gov-direct ;;
    *) echo "unknown source: $1" ;;
  esac
}

if [ $# -eq 0 ]; then
  set -- poi libreoffice tika python-docx python-pptx openpyxl docx4j open-xml-sdk xlsxwriter closedxml \
    exceljs calamine shapecrawler docxtemplater mammoth pandoc format-corpus docx-corpus zenodo data-gov-au gov-direct
fi
for source in "$@"; do run "$source"; done
echo "total: $(wc -l <"$MANIFEST") files"

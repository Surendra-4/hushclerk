#!/usr/bin/env bash
# Installs, on Ubuntu 24.04, what the tests use to judge the files this project writes: other programs
# that read them, and the fonts that the PDF tests embed. Without these the tests that need them are
# skipped: ops/src/skipped.ts lists them. Run it from anywhere, after `npm ci`. It asks for root through sudo.
#
#   bash ops/install-readers.sh          everything
#   bash ops/install-readers.sh pdf      qpdf and poppler alone, which the browser tests cannot do without
set -euo pipefail
cd "$(dirname "$0")/.."

sudo apt-get update -qq
sudo apt-get install -y -qq --no-install-recommends qpdf poppler-utils >/dev/null
if [ "${1:-}" = pdf ]; then exit; fi

sudo apt-get install -y -qq --no-install-recommends \
  libxml2-utils libreoffice-calc-nogui libreoffice-impress-nogui libreoffice-writer-nogui fonts-liberation >/dev/null

if [ ! -x .venv/bin/python ]; then python3 -m venv .venv; fi
.venv/bin/pip install --quiet --disable-pip-version-check --only-binary :all: -r ops/python-requirements.txt

# Noto, under the SIL Open Font License, from the project's own repositories, each at one commit.
noto=https://raw.githubusercontent.com/notofonts/notofonts.github.io/fd17544827d0f0b9bb0c4c062f157bc2b324eea2/fonts
cjk=https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/SubsetOTF
fonts=packages/mail/corpus/fonts
mkdir -p "$fonts" packages/xer/corpus
sums='1df075a380fc7cb898acf64c1f7b3b4dd780de3caa860178bf929de35817a913  NotoSans-Bold.ttf
478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823  NotoSans-Regular.ttf
bdff3e5659d67e67def05b33f749683b9376ae819d65d3dd62ac4640b3aaef48  NotoSansArabic-Regular.ttf
6a09c8d797cfc803d32cdc731e809424d74cbaff59f503de34ade421a08e5bc2  NotoSansDevanagari-Bold.ttf
4e3c66638958c3e2ab5d37f47a8deb89fffeb7be9985c665a519bbc7ba762313  NotoSansDevanagari-Regular.ttf
cdefaf8efd47045f6820928eba84db5bed7557539328952b5f828315485e02ee  NotoSansHebrew-Regular.ttf
dff723ba59d57d136764a04b9b2d03205544f7cd785a711442d6d2d085ac5073  NotoSansJP-Regular.otf
faa6c9df652116dde789d351359f3d7e5d2285a2b2a1f04a2d7244df706d5ea9  NotoSansSC-Regular.otf'
intact() { (cd "$fonts" && sha256sum --quiet --check) <<<"$sums"; }
# The fonts a cache has brought back are not fetched again. The host answers 503 now and then for minutes
# on end, so the fetch waits ten seconds between its tries: one such moment once failed a whole run.
if ! intact >/dev/null 2>&1; then
  fetch() { curl -sSfL --retry 6 --retry-delay 10 --retry-all-errors -o "$1" "$2"; }
  for script in NotoSans-Regular NotoSans-Bold NotoSansArabic-Regular NotoSansDevanagari-Regular NotoSansDevanagari-Bold NotoSansHebrew-Regular; do
    fetch "$fonts/$script.ttf" "$noto/${script%-*}/hinted/ttf/$script.ttf"
  done
  for country in JP SC; do
    fetch "$fonts/NotoSans$country-Regular.otf" "$cjk/$country/NotoSans$country-Regular.otf"
  done
  intact
fi
# One test needs a font packed as WOFF2, to see it refused.
.venv/bin/python -I -c 'import sys
from fontTools.ttLib import TTFont
font = TTFont(sys.argv[1])
font.flavor = "woff2"
font.save(sys.argv[1].replace(".ttf", ".woff2"))' "$fonts/NotoSans-Regular.ttf"
# The schedule tests look for the same fonts in a folder of their own.
if [ ! -e packages/xer/corpus/fonts ]; then ln -s ../../mail/corpus/fonts packages/xer/corpus/fonts; fi

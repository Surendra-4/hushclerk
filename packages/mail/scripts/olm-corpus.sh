#!/usr/bin/env bash
# Downloads the public .olm archives the OLM reader is checked against into
# packages/mail/corpus/olm/. They are never committed; the tests that use them skip when the
# files are absent. The source is pinned to a commit so a re-download gives the same files.
#
#   outlook_example.olm   test files of teverett/OLMReader (BSD-2-Clause), both exported by
#   bill_rapp.olm         Outlook 2016 for Mac. bill_rapp.olm holds a mailbox of the EDRM Enron
#                         Email Data Set, produced by ZL Technologies, Inc. (CC BY 3.0 US).
set -euo pipefail

cd "$(dirname "$0")/.."
dest=corpus/olm
base=https://raw.githubusercontent.com/teverett/OLMReader/dcd810eb7e4b48d7a95d86f287170a8756124b5d/src/test/resources/Outlook16

mkdir -p "$dest"
for name in outlook_example.olm bill_rapp.olm; do
  if [ ! -s "$dest/$name" ]; then
    curl -fsSL --retry 3 --max-time 120 -o "$dest/$name" "$base/$name"
  fi
done

(cd "$dest" && sha256sum --check --quiet) <<'SUMS'
cb8e3a70c70ca7f5b758fbee63278df0f188361ee987918a405c226286cf685c  outlook_example.olm
344c0f81165b8b082b5715564d9145c1a35985e308438d33c95e3c43f2e8e814  bill_rapp.olm
SUMS

echo "2 archives in $dest"

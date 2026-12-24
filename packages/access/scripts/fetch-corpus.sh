#!/usr/bin/env bash
# Downloads the public sample databases that the corpus tests, the mdbtools cross-check and the
# benchmark read. Nothing here is committed: everything lands in packages/access/corpus/.
#
# usage: packages/access/scripts/fetch-corpus.sh [--large]
#
# Sources
#   mdbtestdata      github.com/mdbtools/mdbtestdata — the mdbtools test files: Microsoft's Access 97
#                    Northwind (nwind.mdb) and an Access 2007 sample. No license file.
#   mdb-reader       github.com/andipaetzold/mdb-reader (MIT) — that reader's fixtures, including
#                    encrypted and password-protected files with known passwords.
#   jackcess         github.com/jahlborn/jackcess (Apache-2.0) — one test set per file format,
#                    Access 97 to 2019, plus files for single features (overflow rows, deleted
#                    columns, complex columns, calculated fields, extended dates).
#   jackcess-encrypt github.com/jahlborn/jackcessencrypt (Apache-2.0) — encrypted databases.
#   jackcess-spannm  github.com/spannm/jackcess (Apache-2.0) — the one test file of this fork that
#                    the original does not have.
#   ucanaccess       github.com/spannm/ucanaccess (Apache-2.0) — real-world shaped test databases.
#   access-parser    github.com/claroty/access_parser (Apache-2.0).
#   northwind        Microsoft's Northwind sample in two later formats: as an .accdb, with two
#                    more Access 365 samples, from github.com/afcks/SampleData; and as an
#                    Access 2000 .mdb from MIT OpenCourseWare 15.561 (Spring 2005). The Access 97
#                    edition is nwind.mdb in mdbtestdata.
# With --large (about 180 MB to download, 1.2 GB on disk), the files the benchmark uses:
#   ntsb             data.ntsb.gov/avdata — the NTSB aviation accident database (avall.mdb), a
#                    U.S. government work in the Access 2000 format.
#   ipeds            nces.ed.gov/ipeds — the IPEDS 2022-23 database, a U.S. government work in
#                    .accdb format: 58 tables, 3.5 million rows.
set -euo pipefail

package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
corpus="$package_dir/corpus"
work="$package_dir/.tmp/corpus-src"
mkdir -p "$corpus" "$work"

copy_databases() {
  local from="$1" to="$2"
  mkdir -p "$to"
  rsync -a --prune-empty-dirs --include='*/' \
    --include='*.[mM][dD][bB]' --include='*.[aA][cC][cC][dD][bB]' --include='*.[mM][dD][eE]' \
    --include='*.[aA][cC][cC][dD][eE]' --include='*.[mM][nN][yY]' \
    --exclude='*' "$from/" "$to/"
}

from_git() {
  local name="$1" url="$2"
  if [ ! -d "$work/$name/.git" ]; then
    rm -rf "${work:?}/$name"
    git clone --quiet --depth 1 "$url" "$work/$name"
  fi
  copy_databases "$work/$name" "$corpus/$name"
  echo "$name: $(find "$corpus/$name" -type f | wc -l) files"
}

from_file() {
  local name="$1" file="$2" url="$3"
  mkdir -p "$corpus/$name"
  if [ ! -s "$corpus/$name/$file" ]; then
    curl --fail --silent --show-error --location --retry 3 -o "$corpus/$name/$file" "$url"
  fi
  echo "$name: $file"
}

from_zip() {
  local name="$1" url="$2"
  if [ -z "$(find "$corpus/$name" -type f 2>/dev/null | head -1)" ]; then
    rm -rf "${work:?}/$name"
    mkdir -p "$work/$name"
    curl --fail --silent --show-error --location --retry 3 -A 'corpus-fetch' -o "$work/$name.zip" "$url"
    unzip -q -o "$work/$name.zip" -d "$work/$name"
    copy_databases "$work/$name" "$corpus/$name"
    rm -rf "${work:?}/$name" "$work/$name.zip"
  fi
  echo "$name: $(find "$corpus/$name" -type f | wc -l) files"
}

from_git mdbtestdata https://github.com/mdbtools/mdbtestdata
from_git mdb-reader https://github.com/andipaetzold/mdb-reader
from_git jackcess https://github.com/jahlborn/jackcess
from_git jackcess-encrypt https://github.com/jahlborn/jackcessencrypt
from_file jackcess-spannm unsupportedSortOrder.accdb \
  https://github.com/spannm/jackcess/raw/master/src/test/resources/data/other/unsupportedSortOrder.accdb
from_git ucanaccess https://github.com/spannm/ucanaccess
from_git access-parser https://github.com/claroty/access_parser
samples=https://github.com/afcks/SampleData/raw/main
from_file northwind 'Northwind Data.accdb' "$samples/999%20-%20Northwind%20Data.accdb"
from_file northwind 'Employee Approval Data.accdb' "$samples/Employee%20Approval%20Data.accdb"
from_file northwind 'Sample Superstore Data Normalized.accdb' "$samples/Sample%20Superstore%20Data%20Normalized.accdb"
ocw=https://ocw.mit.edu/courses/15-561-information-technology-essentials-spring-2005
from_file northwind 'nwind_ps2.mdb' "$ocw/b138fcaac9163315b9e5ba52934d0b98_nwind_ps2.mdb"
from_file northwind 'nwind_ps2_solut.mdb' "$ocw/671675aae3222e916744628ce47bef7e_nwind_ps2_solut.mdb"

if [ "${1:-}" = "--large" ]; then
  from_zip ntsb 'https://data.ntsb.gov/avdata/FileDirectory/DownloadFile?fileID=C%3A%5Cavdata%5Cavall.zip'
  from_zip ipeds 'https://nces.ed.gov/ipeds/tablefiles/zipfiles/IPEDS_2022-23_Final.zip'
fi

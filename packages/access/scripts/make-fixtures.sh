#!/usr/bin/env bash
# Rebuilds the databases in packages/access/tests/fixtures that this project wrote itself, with
# Jackcess: with-jackcess.sh, beside this script, says what it fetches and where it puts it.
#
# usage: packages/access/scripts/make-fixtures.sh [output folder]
#
# The databases start from the empty templates inside the Jackcess jar, so they are Apache-2.0
# works too; tests/fixtures/NOTICE says so.
set -euo pipefail

package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${1:-$package_dir/tests/fixtures}"
mkdir -p "$out"

"$package_dir/scripts/with-jackcess.sh" "$package_dir/scripts/MakeFixtures.java" "$out"
ls -l "$out"

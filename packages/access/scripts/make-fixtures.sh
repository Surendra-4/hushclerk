#!/usr/bin/env bash
# Rebuilds the databases in packages/access/tests/fixtures that this project wrote itself, with
# Jackcess (Apache-2.0), the Java library that writes Access files. Nothing it downloads is kept
# in the repository: a JDK and the Jackcess jars go to packages/access/.tmp/fixture-tools.
#
# usage: packages/access/scripts/make-fixtures.sh [output folder]
#
# The databases start from the empty templates inside the Jackcess jar, so they are Apache-2.0
# works too; tests/fixtures/NOTICE says so.
set -euo pipefail

package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tools="$package_dir/.tmp/fixture-tools"
out="${1:-$package_dir/tests/fixtures}"
maven=https://repo1.maven.org/maven2
mkdir -p "$tools" "$out"

if [ ! -x "$tools/jdk/bin/java" ]; then
  curl --fail --silent --show-error --location -o "$tools/jdk.tar.gz" \
    https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse
  mkdir -p "$tools/jdk"
  tar -xzf "$tools/jdk.tar.gz" -C "$tools/jdk" --strip-components=1
  rm "$tools/jdk.tar.gz"
fi

jar() {
  local path="$1" file
  file="$tools/$(basename "$path")"
  [ -s "$file" ] || curl --fail --silent --show-error --location -o "$file" "$maven/$path"
  printf '%s' "$file"
}

classpath="$(jar com/healthmarketscience/jackcess/jackcess/5.0.4/jackcess-5.0.4.jar)"
classpath="$classpath:$(jar com/healthmarketscience/jackcess/jackcess-encrypt/5.0.2/jackcess-encrypt-5.0.2.jar)"
classpath="$classpath:$(jar org/bouncycastle/bcprov-jdk18on/1.86/bcprov-jdk18on-1.86.jar)"

"$tools/jdk/bin/java" -cp "$classpath" "$package_dir/scripts/MakeFixtures.java" "$out"
ls -l "$out"

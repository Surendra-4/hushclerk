#!/usr/bin/env bash
# Runs a Java program with Jackcess (Apache-2.0), the Java library that writes Access files. Nothing
# it downloads is kept in the repository: a JDK for Linux and the Jackcess jars go to
# packages/access/.tmp/fixture-tools. Each is one exact version, and is not used unless its SHA-256 is
# the one below: what these programs write is served to visitors.
#
# A database such a program makes starts from an empty template inside the Jackcess jar, so it is an
# Apache-2.0 work too. Where one is kept, the text of the licence and a NOTICE have to be kept beside it.
#
# usage: packages/access/scripts/with-jackcess.sh <program.java> [arguments]
set -euo pipefail

package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tools="$package_dir/.tmp/fixture-tools"
maven=https://repo1.maven.org/maven2
mkdir -p "$tools"

# fetch <address> <sha256> <file>: downloads the file unless it is there, and checks it either way.
fetch() {
  [ -s "$3" ] || curl --fail --silent --show-error --location -o "$3" "$1"
  if ! echo "$2  $3" | sha256sum --check --status; then
    echo "$3 is not the file this script was written for: its SHA-256 differs" >&2
    exit 1
  fi
}

# Temurin 21.0.13.1+2. The checksum is the one Adoptium publishes for this archive.
jdk_version=21.0.13.1+2
jdk_sha256=bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e
if ! grep -qs "^FULL_VERSION=\"$jdk_version-LTS\"" "$tools/jdk/release"; then
  fetch "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-${jdk_version/+/%2B}/OpenJDK21U-jdk_x64_linux_hotspot_${jdk_version/+/_}.tar.gz" \
    "$jdk_sha256" "$tools/jdk.tar.gz"
  rm -rf "$tools/jdk"
  mkdir -p "$tools/jdk"
  tar -xzf "$tools/jdk.tar.gz" -C "$tools/jdk" --strip-components=1
  rm "$tools/jdk.tar.gz"
fi

classpath=
while read -r path sha256; do
  jar="$tools/$(basename "$path")"
  fetch "$maven/$path" "$sha256" "$jar"
  classpath="$classpath${classpath:+:}$jar"
done <<'JARS'
com/healthmarketscience/jackcess/jackcess/5.0.4/jackcess-5.0.4.jar 19a7494a56f439a57fda85c059b019b665802085cec5ae8186d1e028cc1bdfbc
com/healthmarketscience/jackcess/jackcess-encrypt/5.0.2/jackcess-encrypt-5.0.2.jar 6dbb05c767a15edd33fad0ca1d054767e71992748f2cba11d227bac00d4e648d
org/bouncycastle/bcprov-jdk18on/1.86/bcprov-jdk18on-1.86.jar 2af190b300cbb0b35e248ccf5f4a06b6072030aeb3da7a98ec73abe5b4cb371f
JARS

"$tools/jdk/bin/java" -cp "$classpath" "$@"

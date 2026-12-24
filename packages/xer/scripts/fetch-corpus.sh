#!/bin/bash
# Downloads the sample .xer files that the corpus tests and cross-check.ts read into
# packages/xer/corpus/, which is never committed. Run it on the server, from anywhere:
#
#     packages/xer/scripts/fetch-corpus.sh
#
# corpus-sources.txt lists the repositories and the commit each is pinned to. A file lands at
# corpus/<owner>__<repository>/<its path with every "/" written "__">, with the bytes git stores
# for it. Running the script again only fetches what is missing.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
corpus="$here/../corpus"
clones="$here/../.tmp/corpus-clones"
mkdir -p "$corpus" "$clones"

grep -v '^#' "$here/corpus-sources.txt" | while IFS='|' read -r repository commit _license _note; do
  [ -n "$repository" ] || continue
  name="${repository//\//__}"
  clone="$clones/$name"
  if [ ! -d "$clone/.git" ]; then
    git init -q "$clone"
    git -C "$clone" remote add origin "https://github.com/$repository.git"
  fi
  # The commit and its trees only: no file contents yet.
  git -C "$clone" fetch -q --depth 1 --filter=blob:none origin "$commit"

  # "<mode> blob <object id><tab><path>" for every .xer file of the commit.
  listing="$clones/$name.listing"
  git -C "$clone" -c core.quotePath=false ls-tree -r "$commit" | grep -i '\.xer$' > "$listing" || true

  # Their contents in one request, by object id; asking for them one by one takes minutes.
  missing="$clones/$name.missing"
  : > "$missing"
  while IFS=$'\t' read -r entry path; do
    [ -f "$corpus/$name/${path//\//__}" ] || echo "${entry##* }" >> "$missing"
  done < "$listing"
  if [ -s "$missing" ]; then
    git -C "$clone" -c fetch.negotiationAlgorithm=noop fetch -q --no-tags --no-write-fetch-head \
      --recurse-submodules=no --filter=blob:none --stdin origin < "$missing"
  fi

  mkdir -p "$corpus/$name"
  while IFS=$'\t' read -r entry path; do
    target="$corpus/$name/${path//\//__}"
    # cat-file gives the stored bytes; a checkout could rewrite the line endings.
    [ -f "$target" ] || git -C "$clone" cat-file blob "${entry##* }" > "$target"
  done < "$listing"
  echo "$repository: $(wc -l < "$listing") files"
done

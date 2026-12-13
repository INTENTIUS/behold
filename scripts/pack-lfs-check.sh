#!/usr/bin/env bash
# Fails when the npm package would carry an LFS pointer in place of a picture.
# A checkout without git-lfs holds a pointer for every LFS file, and npm packs
# it as is: the panel would then serve a 130-byte text file as web/share.png.
#
#   scripts/pack-lfs-check.sh            packs the package (no scripts) and checks it
#   scripts/pack-lfs-check.sh TARBALL    checks a tarball npm pack already wrote
#
# scripts/release-check.sh runs it on the tarball the release publishes.
set -euo pipefail
cd "$(dirname "$0")/.."

pattern='\.(png|jpe?g|gif|webp|ico|mp4|webm|pdf)$'
pointer='version https://git-lfs.github.com/spec/v1'

dir="$(mktemp -d)"
if [ $# -ge 1 ]; then
  tarball="$1"
else
  tarball="$dir/$(npm pack --silent --ignore-scripts --pack-destination "$dir" | tail -1)"
fi
mkdir "$dir/x"
tar -xzf "$tarball" -C "$dir/x"

found=0
binaries=0
while IFS= read -r -d '' f; do
  path="${f#"$dir/x/package/"}"
  shopt -s nocasematch
  [[ "$path" =~ $pattern ]] || { shopt -u nocasematch; continue; }
  shopt -u nocasematch
  binaries=$((binaries + 1))
  if [ "$(head -c ${#pointer} "$f" | LC_ALL=C tr -d '\0')" = "$pointer" ]; then
    echo "$path: packed as an LFS pointer ($(wc -c < "$f" | tr -d ' ') bytes), not the file. Install git-lfs and run 'git lfs pull', then pack again." >&2
    found=1
  fi
done < <(find "$dir/x/package" -type f -print0)

if [ "$found" = 1 ]; then exit 1; fi
echo "pack-lfs-check: $binaries pictures and PDFs in the package are real files, not LFS pointers" >&2

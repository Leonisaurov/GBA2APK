#!/usr/bin/env bash
# Both suites translate their own synthetic guests; no retail ROM is needed.
set -Eeuo pipefail
if [[ $# != 2 ]]; then
    printf 'Usage: %s mGBA-0.10.5-source static-build-directory\n' "$0" >&2
    exit 2
fi
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
mgba_src=$(realpath -- "$1")
mgba_build=$(realpath -- "$2")
[[ $(git -C "$mgba_src" rev-parse HEAD) == 26b7884bc25a5933960f3cdcd98bac1ae14d42e2 ]]
git -C "$mgba_src" diff --quiet HEAD --
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
"${CC:-cc}" -std=gnu11 -O2 -Wall -Wextra -DENABLE_VFS -DENABLE_DIRECTORIES \
    -I"$mgba_src/include" -I"$mgba_build/include" "$here/delta-mgba-oracle.c" \
    "$mgba_build/libmgba.a" -pthread -lm -o "$tmp/oracle"
node "$here/static-bios-delta-differential.js" --native-oracle "$tmp/oracle"
node "$here/dynamic-bios-delta-differential.js" --native-oracle "$tmp/oracle"

#!/usr/bin/env bash
# Synthesize tiny stores; no retail cartridge or Android is used.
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
# Compile our source with fatal warnings; upstream's optional LTO warnings
# are not errors at final link. No modifications to stock mGBA are needed.
"${CC:-cc}" -std=gnu11 -O2 -Wall -Wextra -Werror -DENABLE_VFS -DENABLE_DIRECTORIES \
    -I"$mgba_src/include" -I"$mgba_build/include" -c "$here/text-affine-crossing-mgba.c" -o "$tmp/probe.o"
"${CC:-cc}" "$tmp/probe.o" "$mgba_build/libmgba.a" -pthread -lm -o "$tmp/oracle"
GBA_AFFINE_MODE0_CURSOR=0 node "$here/detached-text-affine-crossing.js" "$tmp/oracle"
GBA_AFFINE_MODE0_CURSOR=1 node "$here/detached-text-affine-crossing.js" "$tmp/oracle"

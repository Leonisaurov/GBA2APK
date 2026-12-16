#!/usr/bin/env bash
# Synthesize tiny MMIO stores; no retail cartridge or Android is used.
# Configure the usual headless static mGBA build with
# -DCMAKE_C_FLAGS=-DCOLOR_16_BIT in a fresh directory (no COLOR_5_6_5).
# Set JAVA_HOME to a JDK with jdk.compiler if java is not already on PATH.
set -Eeuo pipefail
if [[ $# != 2 ]]; then
    printf 'Usage: %s mGBA-0.10.5-source static-RGB555-build-directory\n' "$0" >&2
    exit 2
fi
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
mgba_src=$(realpath -- "$1")
mgba_build=$(realpath -- "$2")
[[ $(git -C "$mgba_src" rev-parse HEAD) == 26b7884bc25a5933960f3cdcd98bac1ae14d42e2 ]]
git -C "$mgba_src" diff --quiet HEAD --
# Stock color_t is part of the video buffer ABI; 32-bit output rounds
# brightness at another precision and cannot serve as an RGB555 oracle.
if ! sed -n 's/^CMAKE_C_FLAGS:STRING=//p' "$mgba_build/CMakeCache.txt" |
    grep -Eq '(^|[[:space:]])-DCOLOR_16_BIT([[:space:]]|$)'; then
    echo 'mGBA oracle must be built with -DCOLOR_16_BIT' >&2
    exit 2
fi
if grep -Eq '^CMAKE_C_FLAGS:STRING=.*COLOR_5_6_5' "$mgba_build/CMakeCache.txt"; then
    echo 'mGBA oracle must be built as RGB555, not RGB565' >&2
    exit 2
fi
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
# Compile our source with fatal warnings; upstream's optional LTO warnings
# are not errors at final link. No modifications to stock mGBA are needed.
"${CC:-cc}" -std=gnu11 -O2 -Wall -Wextra -Werror -DENABLE_VFS -DENABLE_DIRECTORIES \
    -DCOLOR_16_BIT -I"$mgba_src/include" -I"$mgba_build/include" -c "$here/brightness-y-phase-mgba.c" -o "$tmp/probe.o"
"${CC:-cc}" "$tmp/probe.o" "$mgba_build/libmgba.a" -pthread -lm -o "$tmp/oracle"
node "$here/detached-brightness-y-phase.js" "$tmp/oracle"

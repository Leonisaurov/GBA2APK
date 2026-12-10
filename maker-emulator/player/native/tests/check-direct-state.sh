#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_HOST:?set MGBA_HOST to the pinned host mGBA build directory}"
: "${MGBA_SOURCE:?set MGBA_SOURCE to the pinned mGBA source directory}"
: "${SELF_AUTHORED_FIXTURE:?set SELF_AUTHORED_FIXTURE to the red/blue SRAM fixture}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cc -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 -Wall -Wextra -Werror \
    -I./work -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" \
    ./work/direct.c direct_state_test.c "$MGBA_HOST/libmgba.a" -lm -o "$work/check"
cp "$SELF_AUTHORED_FIXTURE" "$work/test.gba"
cd "$work"; ./check

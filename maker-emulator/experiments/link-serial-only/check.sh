#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
U="${MGBA_SOURCE:?Set source for the same pinned stock Maker mGBA build}"
B="${MGBA_HOST:?Set host directory with static libmgba.a and generated includes}"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
"${CC:-cc}" -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 -Wall -Wextra -Werror \
    -I"$U/include" -I"$B/include" serial-only.c "$B/libmgba.a" -lm -o "$work/serial-only"
timeout 20 "$work/serial-only"

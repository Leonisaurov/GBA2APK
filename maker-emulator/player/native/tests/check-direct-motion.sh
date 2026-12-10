#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_HOST:?set MGBA_HOST to the pinned static host mGBA build directory}"
: "${MGBA_SOURCE:?set MGBA_SOURCE to the pinned mGBA source directory}"
: "${SELF_AUTHORED_FIXTURE:?set SELF_AUTHORED_FIXTURE to an authored GBA test cartridge (not a commercial game)}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cc -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 -Wall -Wextra -Werror \
    -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" \
    direct_motion_test.c "$MGBA_HOST/libmgba.a" -lm -o "$work/check"
for rom in tilt gyro gyro2 plain; do cp "$SELF_AUTHORED_FIXTURE" "$work/$rom.gba"; done
cd "$work"
if ! ./check >result.log 2>&1; then tail -80 result.log >&2; exit 1; fi
tail -1 result.log

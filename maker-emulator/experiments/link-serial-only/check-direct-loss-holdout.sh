#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?Point to the pinned stock mGBA source used for the selected Maker tag}"
: "${MGBA_HOST:?Point to its host static library and generated headers}"
w="$(mktemp -d)"
trap 'rm -rf "$w"' EXIT
"${CC:-cc}" -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
  -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" \
  ../../player/native/direct_link.c direct-loss-holdout.c "$MGBA_HOST/libmgba.a" -lm -o "$w/check"
if ! "$w/check" >"$w/log" 2>&1; then tail -60 "$w/log"; exit 1; fi
grep '^PASS ' "$w/log"

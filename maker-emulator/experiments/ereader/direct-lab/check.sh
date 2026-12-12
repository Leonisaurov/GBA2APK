#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${JNI_HEADERS:?JDK include directory}" "${MGBA_SOURCE:?pinned Maker mGBA source}" "${MGBA_HOST:?pinned static host build}"
test "$(git -C "$MGBA_SOURCE" rev-parse HEAD)" = 5013c5a96bc724178a7dcc2beac549a86068a828
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
src=../../player/native
cp "$src"/direct.c "$work/direct.c"
cp native/ereader-lab-owner.h direct-lab/queue-only.inc "$work/"
python3 direct-lab/stage.py "$work/direct.c"
cp "$MGBA_SOURCE/src/gba/cart/ereader.c" "$work/hardened.c"
patch --silent "$work/hardened.c" < mgba-reader-bounds.patch
python3 direct-lab/cart-fixtures.py "$work"
for mode in baseline guarded; do
extra=()
if [[ "$mode" == baseline ]]; then extra=(-DEREADER_PENDING_ONLY_BASELINE); fi
cc "${extra[@]}" -std=gnu11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -DMAKER_LINK -DMAKER_COOP \
  -I"$JNI_HEADERS" -I"$JNI_HEADERS/linux" -I"$work" -I"$src" -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" \
  direct-lab/check.c "$src/direct_link.c" "$work/hardened.c" "$MGBA_HOST/libmgba.a" -pthread -lm -o "$work/check"
if ! "$work/check" "$work/reader.gba" "$work/ordinary.gba" > "$work/log" 2>&1; then
  tail -30 "$work/log"
  exit 1
fi
grep '^PASS ' "$work/log"
rm -f -- "$work/reader.sav" "$work/ordinary.sav"
done

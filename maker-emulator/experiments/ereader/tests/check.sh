#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${MGBA_SOURCE:?Pinned mGBA source directory}"
: "${MGBA_HOST:?Pinned host mGBA build directory}"
: "${ANDROID_SDK_ROOT:?Android SDK root}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp "$MGBA_SOURCE/src/gba/cart/ereader.c" "$work/ereader-hardened.c"
patch --silent "$work/ereader-hardened.c" < mgba-reader-bounds.patch
cc -std=gnu11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -I"$work" \
    -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" tests/ereader-dot-test.c \
    "$MGBA_HOST/libmgba.a" -lm -o "$work/check"
"$work/check"
# Run actual GBA core/guest bus boundary against both scanner variants.
core_flags=(-std=gnu11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA
    -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include")
cc "${core_flags[@]}" tests/ereader-core-test.c "$MGBA_HOST/libmgba.a" -lm -o "$work/core-stock"
cc "${core_flags[@]}" -DCHECK_EREADER_OWNER -pthread tests/ereader-core-test.c "$work/ereader-hardened.c" \
    "$MGBA_HOST/libmgba.a" -lm -o "$work/core-hardened"
javac --release 8 -cp "$ANDROID_SDK_ROOT/platforms/android-35/android.jar" -d "$work" \
    java/*.java tests/EReaderRawTest.java tests/EReaderLocalFixture.java tests/EReaderImportOwnerTest.java tests/EReaderPickerRequestsTest.java
java -cp "$work" com.gitsnup.mgbaandroid.EReaderRawTest
java -cp "$work" com.gitsnup.mgbaandroid.EReaderImportOwnerTest
java -cp "$work" com.gitsnup.mgbaandroid.EReaderPickerRequestsTest

# Author original, deliberately minimal raw test strips; neither is a retail card.
python3 - "$work" <<'PYFIX'
from pathlib import Path
import sys
work = Path(sys.argv[1])
for name, size, marker in (("short", 1872, 2), ("long", 2912, 4)):
    (work / (name + ".raw")).write_bytes(bytes([marker]) + bytes(size - 1))
raw = (work / "long.raw").read_bytes()
(work / "truncated.raw").write_bytes(raw[:-1])
(work / "oversize.raw").write_bytes(raw + bytes(8192))
(work / "corrupt.raw").write_bytes(raw[:599] + b"\x01" + raw[600:])
PYFIX
import_fixture() {
    java -cp "$work" com.gitsnup.mgbaandroid.EReaderLocalFixture "$1" "$2" "$3"
}
short_sha="$(sha256sum "$work/short.raw" | cut -d ' ' -f 1)"
long_sha="$(sha256sum "$work/long.raw" | cut -d ' ' -f 1)"
import_fixture "$work/short.raw" "$short_sha" "$work/short.checked"
import_fixture "$work/long.raw" "$long_sha" "$work/long.checked"
for denied in truncated oversize corrupt; do
    if import_fixture "$work/$denied.raw" "$long_sha" "$work/$denied.checked" > "$work/$denied.log" 2>&1; then
        printf 'accepted invalid local fixture: %s\n' "$denied" >&2
        exit 1
    fi
    test ! -e "$work/$denied.checked"
done
grep -q 'raw completa' "$work/truncated.log"
grep -q 'raw completa' "$work/oversize.log"
grep -q 'SHA-256 mismatch' "$work/corrupt.log"
printf 'PASS local raw import refused truncation, oversize and same-size known-fixture corruption\n'
"$work/core-stock" "$work/short.checked" "$work/long.checked"
"$work/core-hardened" "$work/short.checked" "$work/long.checked"

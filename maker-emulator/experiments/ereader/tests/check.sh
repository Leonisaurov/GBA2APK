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
cc "${core_flags[@]}" tests/ereader-core-test.c "$work/ereader-hardened.c" \
    "$MGBA_HOST/libmgba.a" -lm -o "$work/core-hardened"
"$work/core-stock"
"$work/core-hardened"
javac --release 8 -cp "$ANDROID_SDK_ROOT/platforms/android-35/android.jar" -d "$work" \
    java/*.java tests/EReaderRawTest.java
java -cp "$work" com.gitsnup.mgbaandroid.EReaderRawTest

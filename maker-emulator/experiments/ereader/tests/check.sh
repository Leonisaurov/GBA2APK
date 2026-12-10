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
javac --release 8 -cp "$ANDROID_SDK_ROOT/platforms/android-35/android.jar" -d "$work" \
    java/*.java tests/EReaderRawTest.java
java -cp "$work" com.gitsnup.mgbaandroid.EReaderRawTest

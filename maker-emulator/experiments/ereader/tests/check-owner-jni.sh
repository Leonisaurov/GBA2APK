#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${MGBA_SOURCE:?pinned Maker mGBA source}" "${MGBA_PIC:?pinned static PIC build}" "${JNI_HEADERS:?JDK include directory}"
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
cp "$MGBA_SOURCE/src/gba/cart/ereader.c" "$temp/ereader-hardened.c"
patch --silent "$temp/ereader-hardened.c" < mgba-reader-bounds.patch
extra=()
if [[ -d "$JNI_HEADERS/linux" ]]; then extra=(-I"$JNI_HEADERS/linux"); fi
cc -shared -fPIC -std=gnu11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -DCHECK_EREADER_OWNER \
   -I"$MGBA_SOURCE/include" -I"$MGBA_PIC/include" -I"$JNI_HEADERS" "${extra[@]}" tests/ereader-owner-jni.c \
   "$temp/ereader-hardened.c" "$MGBA_PIC/libmgba.a" -pthread -lm -o "$temp/reader.so"
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$temp" \
   java/EReaderRaw.java java/EReaderImportOwner.java tests/EReaderOwnerJniTest.java
java -Xcheck:jni -cp "$temp" com.gitsnup.mgbaandroid.EReaderOwnerJniTest "$temp/reader.so"

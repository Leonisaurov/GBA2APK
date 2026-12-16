#!/usr/bin/env bash
# Diagnostic of the known native boundary, not an Android or cable claim.
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_ARCHIVE:?Set the official Maker-pinned archive}"
: "${MGBA_SOURCE:?Set matching unpacked upstream sources}"
: "${MGBA_HOST:?Set matching trusted static host build with GBA/VFS}"
pin=5013c5a96bc724178a7dcc2beac549a86068a828
printf '%s  %s\n' 0111db2635d2c7c0756181a089f0b0ebc37bc69350bbf689a7ffd8dd0a73261b "$MGBA_ARCHIVE" | sha256sum -c -
for source in include/mgba/gba/interface.h include/mgba/internal/gba/{gba,sio}.h src/{arm/arm,gba/{core,sio,video}}.c; do
    tar xOf "$MGBA_ARCHIVE" "mgba-android-$pin/$source" | cmp -s - "$MGBA_SOURCE/$source" ||
        { echo "Source differs from Maker pin: $source" >&2; exit 1; }
done
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
python3 - "$work" <<'PY'
from pathlib import Path
import struct
import sys

rom = bytearray(512)
struct.pack_into("<I", rom, 0, 0xea00002e)
rom[0xa0:0xac] = b"LINK CONTROL"
rom[0xac:0xb0] = b"QALC"
rom[0xb0:0xb2] = b"00"
rom[0xb2] = 0x96
rom[0xbd] = (-0x19 - sum(rom[0xa0:0xbd])) & 255
# Select MULTI once. Alternate RCNT with a NOP that puts the guest's
# store on the same core step as VBlank on the official pinned build.
code = (0xe59f0018, 0xe3a01a02, 0xe1c010b0, 0xe3a01000, 0xe1c010bc,
        0xe2211902, 0xe1a00000, 0xeafffffb, 0x04000128)
struct.pack_into("<9I", rom, 0xc0, *code)
(Path(sys.argv[1]) / "control.gba").write_bytes(rom)
PY
"${CC:-cc}" -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA \
    -Wall -Wextra -Werror -O2 -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" -I.. \
    ../direct_link.c direct_link_exact_frame_end.c "$MGBA_HOST/libmgba.a" -lm -o "$work/probe"
timeout 20 "$work/probe" "$work/control.gba" | grep -E '^(COLLISION|RESULT)'
# Optional exact JNI/JVM validation, for callers with JDK JNI headers.
if [[ -n ${JNI_HEADERS:-} ]]; then
    extra=()
    if [[ -d $JNI_HEADERS/linux ]]; then extra=(-I"$JNI_HEADERS/linux"); fi
    "${CC:-cc}" -std=c11 -D_GNU_SOURCE -DMAKER_LINK -DENABLE_VFS -DENABLE_DIRECTORIES \
        -DM_CORE_GBA -Wall -Wextra -Werror -O2 -fPIC -shared \
        -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" -I"$JNI_HEADERS" "${extra[@]}" \
        ../direct_link.c ../direct_link_jni.c direct_link_frame_end_jni.c \
        "$MGBA_HOST/libmgba.a" -pthread -lm -o "$work/frame-end.so"
    src=../../src/main/java/com/gitsnup/mgbaandroid
    "${JAVA:-java}" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$work" \
        "$src"/DirectLink{Owner,Native}.java "$src"/DirectLan{Tls,Wire,Channel}.java \
        DirectLinkExactFrameEndTest.java
    "${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=MakerFrameBoundary \
        -validity 1 -storetype PKCS12 -keystore "$work/key.p12" -storepass lab-only-password >/dev/null 2>&1
    timeout 20 "${JAVA:-java}" -ea -cp "$work" com.gitsnup.mgbaandroid.DirectLinkExactFrameEndTest \
        "$work/frame-end.so" "$work/control.gba" "$work/key.p12" | grep -o 'PASS exact .*'
fi

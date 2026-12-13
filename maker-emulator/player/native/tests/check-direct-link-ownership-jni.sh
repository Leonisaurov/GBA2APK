#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?Exact pinned Maker mGBA source}" "${MGBA_PIC:?Host libmgba.a PIC build and includes}"
: "${JNI_HEADERS:?Host JNI headers with jni.h}" "${MGBA_ARCHIVE:?Verified source archive}"
echo "0111db2635d2c7c0756181a089f0b0ebc37bc69350bbf689a7ffd8dd0a73261b  $MGBA_ARCHIVE" | sha256sum -c -
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
src=../../src/main/java/com/gitsnup/mgbaandroid
extra=()
if [[ -d $JNI_HEADERS/linux ]]; then extra=(-I"$JNI_HEADERS/linux"); fi
"${CC:-cc}" -std=c11 -fPIC -shared -D_GNU_SOURCE -DMAKER_LINK -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
    -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_PIC/include" -I"$JNI_HEADERS" "${extra[@]}" \
    ../direct_link.c ../direct_link_jni.c direct_link_host_jni.c "$MGBA_PIC/libmgba.a" -pthread -lm -o "$work/link.so"
python3 - "$work/cart.gba" "$work/idle0.gba" <<'PY'
import struct,sys
rom=bytearray(512)
struct.pack_into("<I",rom,0,0xea00002e)  # A32 branch to 0xC0
rom[0xa0:0xac]=b"QA LINK LOCK"
rom[0xac:0xb0]=b"QALQ"
rom[0xb0:0xb2]=b"00"
rom[0xb2]=0x96
rom[0xbd]=(-0x19-sum(rom[0xa0:0xbd]))&255
struct.pack_into("<IIIIII",rom,0xc0,0xe59f000c,0xe3a01a02,0xe1c010b0,0xeafffffe,0xe1a00000,0x04000128)
# Writes 0x2000 to SIOCNT, then loops; all bytes authored in this script.
open(sys.argv[1],"wb").write(rom)
# The authenticated rejoin fixture explicitly selects serial via RCNT
# before writing MULTI to SIOCNT, then idles without requesting transfers.
struct.pack_into("<8I",rom,0xc0,0xe59f0014,0xe3a01000,0xe1c010bc,0xe3a01a02,
                 0xe1c010b0,0xeafffffe,0xe1a00000,0x04000128)
open(sys.argv[2],"wb").write(rom)
PY
compile(){
    mkdir -p "$2"
    "${JAVA:-java}" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$2" \
        "$1" "$src/DirectLinkNative.java" DirectLinkHostTest.java DirectLinkNativeOwnershipProbe.java
}
compile "$src/DirectLinkOwner.java" "$work/fixed"
timeout 20 "${JAVA:-java}" -ea -cp "$work/fixed" com.gitsnup.mgbaandroid.DirectLinkNativeOwnershipProbe \
    "$work/link.so" "$work/cart.gba"
# Verify separate fresh authentication and native reattachment after real TCP/TLS disconnect.
mkdir -p "$work/reconnect"
cp "$work/idle0.gba" "$work/idle1.gba"
"${JAVA:-java}" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$work/fixed" -d "$work/reconnect" \
    "$src"/DirectLan{Tls,Wire,Channel}.java DirectLinkTlsReconnectProbe.java
"${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=EphemeralMakerTlsReconnect \
    -validity 1 -storetype PKCS12 -keystore "$work/key.p12" -storepass lab-only-password >/dev/null 2>&1
timeout 20 "${JAVA:-java}" -ea -cp "$work/fixed:$work/reconnect" com.gitsnup.mgbaandroid.DirectLinkTlsReconnectProbe \
    "$work/link.so" "$work/key.p12" "$work/idle0.gba" "$work/idle1.gba"
if [[ -n ${BASELINE_OWNER:-} ]]; then
    mkdir "$work/old-source"
    cp -- "$BASELINE_OWNER" "$work/old-source/DirectLinkOwner.java"
    compile "$work/old-source/DirectLinkOwner.java" "$work/old"
    if timeout 20 "${JAVA:-java}" -ea -cp "$work/old" com.gitsnup.mgbaandroid.DirectLinkNativeOwnershipProbe \
        "$work/link.so" "$work/cart.gba" >"$work/baseline.log" 2>&1; then
        echo 'Unexpected JNI baseline pass' >&2; exit 1
    fi
    grep -F 'java.lang.AssertionError: second owner released real native Link lock' "$work/baseline.log"
fi

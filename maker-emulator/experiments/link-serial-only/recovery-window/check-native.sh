#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?}" "${MGBA_PIC:?}" "${JNI_HEADERS:?}"
temp="$(mktemp -d)";trap 'rm -rf "$temp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
native=../../../player/native
src=../../../player/src/main/java/com/gitsnup/mgbaandroid
extra=();if [[ -d "$JNI_HEADERS/linux" ]]; then extra=(-I"$JNI_HEADERS/linux");fi
"${CC:-cc}" -std=c11 -fPIC -shared -D_GNU_SOURCE -DMAKER_LINK -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
 -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_PIC/include" -I"$JNI_HEADERS" "${extra[@]}" \
 "$native/direct_link.c" "$native/direct_link_jni.c" "$native/tests/direct_link_host_jni.c" \
 "$MGBA_PIC/libmgba.a" -pthread -lm -o "$temp/link.so"
for role in 0 1; do
    if [[ -n "${GBA_LLVM:-}" ]]; then
        "$GBA_LLVM/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
            -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,../rearm.ld \
            -DLOCAL_ROLE="$role" ../rearm-header.s ../rearm-guest.c -o "$temp/role$role.elf"
        "$GBA_LLVM/llvm-objcopy" -O binary "$temp/role$role.elf" "$temp/role$role.gba"
    else
        : "${GBA_AGBCC_ARM:?}" "${GBA_BINUTILS:?}"
        printf '%s\n' 'typedef unsigned short uint16_t; typedef unsigned int uint32_t; typedef unsigned char uint8_t;' > "$temp/stdint.h"
        "${CC:-cc}" -E -P -nostdinc -I"$temp" -DLOCAL_ROLE="$role" ../rearm-guest.c > "$temp/role$role.i"
        "$GBA_AGBCC_ARM" -O2 -o "$temp/role$role.s" "$temp/role$role.i" >"$temp/agbcc.log" 2>&1 || { cat "$temp/agbcc.log"; exit 1; }
        # Old GCC emits a hosted CRT hook at main; the fixture has no constructors.
        printf '\n.global __gccmain\n__gccmain:\n bx lr\n' >> "$temp/role$role.s"
        "${GBA_BINUTILS}as" -mcpu=arm7tdmi -o "$temp/header.o" ../rearm-header.s
        "${GBA_BINUTILS}as" -mcpu=arm7tdmi -o "$temp/body.o" "$temp/role$role.s"
        "${GBA_BINUTILS}ld" -T ../rearm.ld -o "$temp/role$role.elf" "$temp/header.o" "$temp/body.o"
        "${GBA_BINUTILS}objcopy" -O binary "$temp/role$role.elf" "$temp/role$role.gba"
    fi
    cp "$temp/role$role.gba" "$temp/unsafe$role.gba"
done
"${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=EphemeralMakerRecoveryFixture \
    -validity 1 -storetype PKCS12 -keystore "$temp/key.p12" -storepass lab-only-password >/dev/null 2>&1
sources=("$src"/DirectLink{Owner,Native}.java "$src"/DirectLan{Tls,Wire,Channel}.java
  "$native/tests/DirectLinkHostTest.java" SafeRecoveryWindow.java RecoveryNativeHoldout.java)
if command -v "${j}javac" >/dev/null; then
  "${j}javac" --release 8 -d "$temp" "${sources[@]}"
else
  "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$temp" "${sources[@]}"
fi
if ! timeout 40 "${j}java" -ea -cp "$temp" com.gitsnup.mgbaandroid.RecoveryNativeHoldout \
    "$temp/link.so" "$temp/key.p12" "$temp/role0.gba" "$temp/role1.gba" "$temp/unsafe0.gba" "$temp/unsafe1.gba" >"$temp/result" 2>&1; then
  tail -60 "$temp/result" >&2;exit 1
fi
# Native logging may interleave a prefix with a complete Java status marker.
for marker in 'PASS sealed four old native IRQs' 'PASS late solo frame from role 0' 'PASS late solo frame from role 1'; do
  if ! grep -Fq "$marker" "$temp/result"; then tail -60 "$temp/result" >&2;exit 1;fi
done
sed -n 's/^.*\(PASS .*\)$/\1/p' "$temp/result"

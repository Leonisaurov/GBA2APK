#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?}" "${MGBA_PIC:?}" "${GBA_LLVM:?}" "${JNI_HEADERS:?}"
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
    "$GBA_LLVM/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
        -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,../rearm.ld \
        -DLOCAL_ROLE="$role" ../rearm-header.s ../rearm-guest.c -o "$temp/role$role.elf"
    "$GBA_LLVM/llvm-objcopy" -O binary "$temp/role$role.elf" "$temp/role$role.gba"
    cp "$temp/role$role.gba" "$temp/unsafe$role.gba"
done
"${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=EphemeralMakerRecoveryFixture \
    -validity 1 -storetype PKCS12 -keystore "$temp/key.p12" -storepass lab-only-password >/dev/null 2>&1
"${j}javac" --release 8 -d "$temp" "$src"/DirectLink{Owner,Native}.java "$src"/DirectLan{Tls,Wire,Channel}.java \
  "$native/tests/DirectLinkHostTest.java" SafeRecoveryWindow.java RecoveryNativeHoldout.java
if ! timeout 40 "${j}java" -ea -cp "$temp" com.gitsnup.mgbaandroid.RecoveryNativeHoldout \
    "$temp/link.so" "$temp/key.p12" "$temp/role0.gba" "$temp/role1.gba" "$temp/unsafe0.gba" "$temp/unsafe1.gba" >"$temp/result" 2>&1; then
  tail -60 "$temp/result" >&2;exit 1
fi
grep '^PASS ' "$temp/result"

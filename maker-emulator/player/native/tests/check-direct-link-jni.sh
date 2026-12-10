#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?Set exact pinned Maker mGBA source path}"
: "${MGBA_PIC:?Set host libmgba.a built with CMAKE_POSITION_INDEPENDENT_CODE=ON}"
: "${GBA_LLVM:?Set ARM-capable clang/lld/llvm-objcopy directory (Android NDK LLVM bin)}"
: "${JNI_HEADERS:?Set directory containing jni.h (Android NDK or host JDK)}"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
fixture=../../../experiments/link-serial-only
src=../../src/main/java/com/gitsnup/mgbaandroid
if [[ -d "$JNI_HEADERS/linux" ]]; then EXTRA=(-I"$JNI_HEADERS/linux"); else EXTRA=(); fi
"${CC:-cc}" -std=c11 -fPIC -shared -D_GNU_SOURCE -DMAKER_LINK -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
    -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_PIC/include" -I"$JNI_HEADERS" "${EXTRA[@]}" \
    ../direct_link.c ../direct_link_jni.c direct_link_host_jni.c "$MGBA_PIC/libmgba.a" -pthread -lm -o "$work/link.so"
for role in 0 1; do
    "$GBA_LLVM/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
        -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,"$fixture/rearm.ld" \
        -DLOCAL_ROLE="$role" "$fixture/rearm-header.s" "$fixture/rearm-guest.c" -o "$work/role$role.elf"
    "$GBA_LLVM/llvm-objcopy" -O binary "$work/role$role.elf" "$work/role$role.gba"
    cp "$work/role$role.gba" "$work/drop$role.gba"
done
"${JAVAC:-javac}" --release 8 -d "$work" "$src/DirectLinkOwner.java" "$src/DirectLinkNative.java" DirectLinkHostTest.java
if ! timeout 45 "${JAVA:-java}" -ea -cp "$work" com.gitsnup.mgbaandroid.DirectLinkHostTest \
    "$work/link.so" "$work/role0.gba" "$work/role1.gba" "$work/drop0.gba" "$work/drop1.gba" >"$work/result" 2>&1; then
    tail -80 "$work/result" >&2; exit 1
fi
grep '^PASS ' "$work/result"

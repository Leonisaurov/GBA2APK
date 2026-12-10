#!/usr/bin/env bash
# Build the exact JNI and synthetic cartridge pair; never use a player ROM.
set -euo pipefail
cd "$(dirname "$0")"
out="${1:?absolute output path}"
[[ "$out" == /* && ! -e "$out" ]] || exit 64
sdk="${ANDROID_SDK_ROOT:?SDK required}"
repo=../../..
native="$repo/player/native"
fixture=../../link-serial-only
mkdir -m 0700 "$out"
base="${MAKER_BT_NATIVE_BASE:-$out/pinned}"
if [[ -z "${MAKER_BT_NATIVE_BASE:-}" ]]; then
    NATIVE_OUT="$base" bash "$repo/scripts/build-native.sh" x86_64 >"$out/native-build.log" 2>&1 ||
        { tail -80 "$out/native-build.log" >&2; exit 1; }
fi
core="$base/obj-x86_64/mgba"
if [[ ! -f "$core/libmgba.a" ]]; then core="$base/object-x86_64/mgba"; fi
b="$sdk/ndk/28.1.13356709/toolchains/llvm/prebuilt/linux-x86_64/bin"
"$b/x86_64-linux-android26-clang" -shared -fPIC -O2 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES \
    -DM_CORE_GBA -DMAKER_LINK -Wall -Wextra -Werror -I"$base/upstream/include" -I"$core/include" \
    "$native/direct_link.c" "$native/direct_link_jni.c" "$native/tests/direct_link_host_jni.c" \
    "$core/libmgba.a" -llog -lz -ldl -lm -Wl,-z,max-page-size=16384 \
    -o "$out/libclassic_link_fixture.so"
"$b/llvm-readelf" -lW "$out/libclassic_link_fixture.so" |
    awk '$1=="LOAD" {seen++; if($NF!="0x4000") bad++} END {exit(!seen || bad)}'
for role in 0 1; do
    "$b/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
        -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,"$fixture/rearm.ld" \
        -DLOCAL_ROLE="$role" "$fixture/rearm-header.s" "$fixture/rearm-guest.c" -o "$out/role$role.elf"
    "$b/llvm-objcopy" -O binary "$out/role$role.elf" "$out/role$role.gba"
done
if cmp -s "$out/role0.gba" "$out/role1.gba"; then exit 1; fi
echo 'PASS exact x86_64 Android JNI with two generated synthetic cartridge role assets'

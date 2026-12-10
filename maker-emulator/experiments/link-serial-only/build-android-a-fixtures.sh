#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${GBA_LLVM:?Set ARM-capable clang/lld/llvm-objcopy directory (NDK LLVM bin)}"
: "${1:?Supply directory for the two authored fixtures}"
out="$1"
mkdir -p "$out"
work="$(mktemp -d)"; trap 'rm -rf -- "$work"' EXIT
for role in 0 1; do
    "$GBA_LLVM/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
        -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,rearm.ld \
        -DLOCAL_ROLE="$role" rearm-header.s android-a-fixture.c -o "$work/role$role.elf"
    "$GBA_LLVM/llvm-objcopy" -O binary "$work/role$role.elf" "$out/link-a-role$role.gba"
done
if cmp -s "$out/link-a-role0.gba" "$out/link-a-role1.gba"; then
    echo "Expected distinct Link role assets" >&2; exit 1
fi
sha256sum "$out"/link-a-role?.gba

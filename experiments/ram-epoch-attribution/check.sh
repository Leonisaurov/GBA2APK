#!/usr/bin/env bash
set -euo pipefail
[[ $# == 1 ]] || { echo 'Usage: check.sh CLANG (with ARM_NONE_EABI_PREFIX if needed)' >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
fixtures="$here/../compiler-holdout-ram-epochs"
d="$(mktemp -d)"; trap 'rm -rf "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
clang="$1"
"$clang" --version | sed -n '1p'
for name in first second arm; do
    isa=thumb; mask=42
    if [[ $name == second ]]; then mask=85; elif [[ $name == arm ]]; then isa=arm; mask=18; fi
    "$clang" --target=arm-none-eabi -mcpu=arm7tdmi -m"$isa" -Os -ffreestanding -fno-builtin -fno-unwind-tables \
        -DSYMBOL="code_$name" -DSECTION=\".guest_$name\" -DMASK="$mask" -c "$fixtures/own.c" -o "$d/$name.o"
done
for mode in 0 1; do
    "${a}as" --defsym "replace_arm=$mode" --defsym disjoint=0 "$fixtures/startup.s" -o "$d/boot.o"
    "${a}ld" -T "$fixtures/banks.ld" "$d/boot.o" "$d/first.o" "$d/second.o" "$d/arm.o" -o "$d/$mode.elf"
    "${a}objcopy" -O binary "$d/$mode.elf" "$d/$mode.gba"
done
node "$here/check.js" "$d/0.gba" "$d/1.gba"

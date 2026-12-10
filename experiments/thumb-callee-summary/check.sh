#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "$0")" && pwd)
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
d=$(mktemp -d "$1/callee-summary.XXXXXX");trap 'rm -rf "$d"' EXIT
for i in 0 1 2; do
 "${arm}as" --defsym "variant=$i" "$self/guest.s" -o "$d/$i.o"
 "${arm}ld" -e leaf -Ttext 0x08000000 "$d/$i.o" -o "$d/$i.elf"
 "${arm}objcopy" -O binary "$d/$i.elf" "$d/$i.bin"
done
node "$self/test.js" "$d"

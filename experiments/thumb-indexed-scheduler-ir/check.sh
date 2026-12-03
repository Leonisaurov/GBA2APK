#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "$0")" && pwd)
d=$(mktemp -d "$1/thumb-scheduler-ir.XXXXXX");trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
for row in '0 0 a' '1 0 b' '0 1 step' '0 2 mask' '0 3 lane' '0 4 branch' '0 5 call' '0 6 clobber' '0 7 side'; do
 read -r layout mutant name <<<"$row"
 "${arm}as" --defsym "layout=$layout" --defsym "mutant=$mutant" "$self/guest.s" -o "$d/$name.o"
 "${arm}ld" -e entry -Ttext 0x08000000 "$d/$name.o" -o "$d/$name.elf"
 "${arm}objcopy" -O binary "$d/$name.elf" "$d/$name.bin"
 "${arm}nm" -n "$d/$name.elf" >"$d/$name.symbols"
done
node "$self/test.js" "$d"

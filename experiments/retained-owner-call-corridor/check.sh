#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
d=$(mktemp -d "$1/owner-corridor.XXXXXX"); trap 'rm -rf "$d"' EXIT
for variant in 0 1 2 3; do
  "${arm}as" --defsym "variant=$variant" "$here/guest.s" -o "$d/guest.o"
  "${arm}ld" -e publisher -Ttext 0x08000000 "$d/guest.o" -o "$d/guest.elf"
  "${arm}objcopy" -O binary "$d/guest.elf" "$d/$variant.bin"
  "${arm}nm" -n "$d/guest.elf" >"$d/$variant.symbols"
done
node "$here/check.js" "$d"

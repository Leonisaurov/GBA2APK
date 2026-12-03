#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
"${a}as" "$root/experiments/compiler-holdout-init-order/boot.s" -o "$d/boot.o"
"${a}as" --defsym TERMINAL_CALLBACK=0 "$root/experiments/init-terminal-bound/guest.s" -o "$d/test.o"
"${a}ld" -s -T "$root/experiments/init-terminal-bound/layout.ld" "$d/boot.o" "$d/test.o" -o "$d/test.elf"
"${a}objcopy" -O binary "$d/test.elf" "$d/test.gba"
rm "$d/test.elf"
node "$here/check.js" "$d/test.gba"

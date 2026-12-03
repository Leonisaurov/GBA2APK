#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
ref=$(realpath -e "$1"); d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
"${arm}as" "$here/alloc.s" -o "$d/test.o"
"${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
"${arm}objcopy" -O binary "$d/test.elf" "$d/test.gba"
"${arm}nm" "$d/test.elf" >"$d/symbols"
snapshot=$(timeout 8s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/test.gba")
[[ "$snapshot" == 'ffffffff 00020000 02004120 00000002 00000000 7c592ab1 64face71 64face71 ffffffff 00000100' ]]
node "$here/check.js" "$d/test.gba" "$d/symbols"
echo 'PASS mutable heap header, unsigned trim edge, complete 258-word bin recurrence and neighbor canaries'

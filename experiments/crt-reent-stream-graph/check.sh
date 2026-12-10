#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
ref=$(realpath -e "$1"); d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
"${arm}as" "$here/reent.s" -o "$d/test.o"
"${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
"${arm}objcopy" -O binary "$d/test.elf" "$d/test.gba"
"${arm}nm" "$d/test.elf" >"$d/symbols"
snapshot=$(timeout 8s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/test.gba")
[[ "$snapshot" == '03001288 00000000 00000019 00000000 00000004 7c592ab1 00000008 00000008 73428167 54bc7831' ]]
node "$here/check.js" "$d/test.gba" "$d/symbols"
node "$here/check-pointer.js" "$d/test.gba" "$d/symbols"
echo 'PASS getter, mutable errno, initial clear, three runtime flag/fd slots, and canaries'

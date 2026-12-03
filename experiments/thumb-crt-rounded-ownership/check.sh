#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
ref=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
"${arm}as" "$here/startup.s" -o "$d/test.o"
"${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
"${arm}objcopy" -O binary "$d/test.elf" "$d/test.gba"
symbol(){ "${arm}nm" "$d/test.elf" | awk -v label="$1" '$3==label {print $1}'; }
addr=$(symbol data_source)
src=$(printf '%08x' "$((16#$addr+8))")
read -r a b r1 r2 execend done pc rest < <(timeout 8s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/test.gba")
[[ "$a $b $r1 $r2 $execend $done $pc" == "29af6c51 e4a17b35 $src 03001148 03001584 7c592ab1 0000006d" ]]
node "$here/check-ownership.js" "$d/test.gba" "$addr" "$(symbol code_source)"
echo 'PASS real Thumb CRT loop: length 5 rounds to 8 with R1/R2 writeback; separate copied Thumb root actually executed'

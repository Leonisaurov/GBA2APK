#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
ref=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
"${arm}as" "$here/selector.s" -o "$d/test.o"
"${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
"${arm}objcopy" -O binary "$d/test.elf" "$d/test.gba"
"${arm}nm" "$d/test.elf" >"$d/symbols"
snapshot=$(timeout 8s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/test.gba")
[[ "$snapshot" == '0000075e 000019d2 000019d2 00000002 0000075e 7c592ab1 00002abd e7654abc 00000000 00000000' ]]
node "$here/check-proof.js" "$d/test.gba" "$d/symbols" "$d"
if grep -Eiq 'e6655abb|03001564|0000075e' "$d/NativeGnuCrtWords.java";then exit 1;fi
grep -Fq 'return -1;' "$d/NativeGnuCrtWords.java"
echo 'PASS palette title → skin → rejected high enum → title; palette[1] and neighboring IWRAM word unchanged'

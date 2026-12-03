#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
for layout in 0 1; do
 if [[ $layout == 0 ]]; then settings=(OWNER=0x02001100 ARENA=0x02006000 INDEX=2 STRIDE=28 COUNT=5 OWNER_PTR=8 OTHER=16 SLOT=4 ACTIVE=23 MARK=45 CODE_PAD=24)
 else settings=(OWNER=0x03001100 ARENA=0x03002600 INDEX=3 STRIDE=44 COUNT=6 OWNER_PTR=12 OTHER=4 SLOT=20 ACTIVE=31 MARK=75 CODE_PAD=62); fi
 args=();for x in "${settings[@]}";do args+=(--defsym "$x");done
 for bad in 0 1 2 3; do
  "${a}as" "${args[@]}" --defsym "NEG=$bad" "$here/guest.s" -o "$d/$layout-$bad.o"
  "${a}ld" -s -T "$here/layout.ld" "$d/$layout-$bad.o" -o "$d/$layout-$bad.elf"
  "${a}objcopy" -O binary "$d/$layout-$bad.elf" "$d/$layout-$bad.gba"
  rm "$d/$layout-$bad.elf"
 done
done
node "$here/test.js" "$d"
if [[ $# == 1 ]];then
 timeout 15 python3 "$here/reference.py" "$1" "$d/0-0.gba" 1 45
 timeout 15 python3 "$here/reference.py" "$1" "$d/1-0.gba" 1 75
fi

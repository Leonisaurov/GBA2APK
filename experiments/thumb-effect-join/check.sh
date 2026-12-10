#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
cap="$self/../thumb-effect-ir"
d=$(mktemp -d "$1/thumb-effect-join.XXXXXX"); trap 'rm -rf "$d"' EXIT
t="$d/tools"; mkdir "$t"
for f in "$root/tools/"*; do [[ ${f##*/} == recompiler.js || ${f##*/} == generated ]] || ln -s "$f" "$t/"; done
ln -s "$cap/effects.js" "$t/effects.js"
node "$cap/instrument.js" "$root/tools/recompiler.js" "$t/recompiler.js"
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
for v in closed dynamic; do
 valve=0; if [[ "$v" == dynamic ]]; then valve=1; fi
 "${arm}as" --defsym "dynamic=$valve" "$self/guest.s" -o "$d/$v.o"
 "${arm}ld" -Ttext 0x08000000 "$d/$v.o" -o "$d/$v.elf"
 "${arm}objcopy" -O binary "$d/$v.elf" "$d/$v.gba"
 "${arm}nm" "$d/$v.elf" >"$d/$v.symbols"
 timeout 25s node "$t/recompiler.js" "$d/$v.gba" 80 --java-dir "$d/$v" --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$v.json"
done
node "$self/test.js" "$d"

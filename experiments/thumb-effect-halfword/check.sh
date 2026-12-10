#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
d=$(mktemp -d "$1/thumb-effect.XXXXXX"); trap 'rm -rf "$d"' EXIT
t="$d/tools"; mkdir "$t"
for f in "$root/tools/"*; do [[ ${f##*/} == recompiler.js || ${f##*/} == generated ]] || ln -s "$f" "$t/"; done
printf 'module.exports=require("%s/effects.js");\n' "$self" >"$t/effects.js"
node "$self/../thumb-effect-ir/instrument.js" "$root/tools/recompiler.js" "$t/recompiler.js"
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
"${arm}as" "$self/guest.s" -o "$d/guest.o"
"${arm}ld" -Ttext 0x08000000 "$d/guest.o" -o "$d/guest.elf"
"${arm}objcopy" -O binary "$d/guest.elf" "$d/guest.gba"
"${arm}nm" "$d/guest.elf" >"$d/symbols"
for v in base probe; do
 src="$root/tools/recompiler.js"; if [[ $v == probe ]]; then src="$t/recompiler.js"; fi
 timeout 25s node "$src" "$d/guest.gba" 80 --java-dir "$d/$v" --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$v.json"
done
diff -r "$d/base" "$d/probe"
node "$self/test.js" "$d/probe.json" "$d/symbols" "$d/probe"

#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
: "${ARM_PREFIX:?absolute arm-none-eabi- GNU tools prefix}" "${MGBA_CORE:?trusted mGBA 0.10.5 libretro}"
layout="$here/../compiler-holdout-memmove/layout.ld"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
rows=0
for count in 8 16; do for thumb in 0 1; do for iwram in 0 1; do
 for wait in 0 4 16 20; do for order in 1 2; do
  for pair in 000 010 100 110 001 111; do
    store=${pair:0:1} load=${pair:1:1} alias=${pair:2:1}
    "${ARM_PREFIX}as" --defsym "ALIAS=$alias" --defsym "PAIRS=$count" --defsym "T32=$thumb" --defsym "WRAM=$iwram" --defsym "CFG=$wait" --defsym "STORE_IWRAM=$store" --defsym "LOAD_IWRAM=$load" --defsym WIDTH=4 --defsym MODE=3 --defsym "MIXED=$order" "$here/boot.s" -o "$tmp/x.o"
    "${ARM_PREFIX}ld" -T "$layout" "$tmp/x.o" -o "$tmp/x.elf"
    "${ARM_PREFIX}objcopy" -O binary "$tmp/x.elf" "$tmp/x.gba"
    "${ARM_PREFIX}objdump" -d "$tmp/x.elf" >"$tmp/x.dis"
    modeled=$(python3 "$here/mixed-manifest.py" "$tmp/x.dis" "$thumb" "$iwram" "$wait" "$store" "$load")
    native=$(python3 "$here/reference.py" "$MGBA_CORE" "$tmp/x.gba" 3 4 "$iwram" "$alias")
    if [[ $modeled != "$native" ]]; then
      printf >&2 'timing mismatch: count=%s thumb=%s iwram=%s wait=%s order=%s pair=%s model=%s native=%s\n' "$count" "$thumb" "$iwram" "$wait" "$order" "$pair" "$modeled" "$native"
      exit 1
    fi
    rows=$((rows + 1))
  done
 done; done
done; done; done
sed '/<timed_begin>:/,/<timed_end>:/ s/\bldr\b/ldmia/' "$tmp/x.dis" > "$tmp/bad.dis"
if python3 "$here/mixed-manifest.py" "$tmp/bad.dis" 1 1 20 1 1 >/dev/null 2>&1; then
  echo 'bad opcode admitted' >&2; exit 1
fi
printf 'PASS %d ordered mixed ARM/Thumb native timing prefixes and unverified-op rejection\n' "$rows"

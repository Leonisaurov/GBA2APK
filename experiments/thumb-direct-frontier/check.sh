#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
base=${GBA2APK_CHECKOUT:-$(cd "$here/../.." && pwd)}
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
w=$(mktemp -d);trap 'rm -rf "$w"' EXIT
"${p}as" "$here/thumb-frontier.s" -o "$w/toy.o"
"${p}ld" -Ttext=0x08000000 "$w/toy.o" -o "$w/toy.elf"
"${p}objcopy" -O binary "$w/toy.elf" "$w/toy.gba"
"${p}nm" -P --defined-only "$w/toy.elf" > "$w/symbols"
end=$(awk '$1=="high_at_end"{print $3}' "$w/symbols")
bytes=$((0x$end-0x08000000+2))
size=$(wc -c < "$w/toy.gba")
((size>=bytes&&size-bytes<=3))
truncate -s "$bytes" "$w/toy.gba"
node --max-old-space-size=384 "$here/capture.js" "$base" "$w/receipts.json" "$w/toy.gba" 48 \
    --profile "$base/tools/profile-empty.json" --no-cartridge --java-dir "$w/java" \
    --audit "$w/audit.json" --reserve-direct-frontier
node "$here/verify.js" "$w/toy.gba" "$w/symbols" "$w/receipts.json" "$w/audit.json"

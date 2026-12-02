#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tool=${ARM_TOOLCHAIN_PREFIX:-arm-none-eabi-}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for layout in 0 1; do
    "${tool}as" -mcpu=arm7tdmi --defsym LAYOUT=$layout -o "$tmp/a.o" "$root/experiments/thumb-sprite-discovery-fixture.s"
    "${tool}ld" -Ttext=0x08000000 -e writerCaller -o "$tmp/a.elf" "$tmp/a.o"
    "${tool}objcopy" -O binary "$tmp/a.elf" "$tmp/a.bin"
    "${tool}nm" "$tmp/a.elf" >"$tmp/a.nm"
    node "$root/experiments/thumb-sprite-discovery.test.js" "$tmp/a.bin" "$tmp/a.nm"
done

#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
: "${ARM_PREFIX:?absolute arm-none-eabi- tool prefix}"
w=$(mktemp -d)
trap 'rm -rf "$w"' EXIT
layout="$here/../compiler-holdout-memmove/layout.ld"
for t in 0 1; do for b in 0 1; do
 for cfg in 0 0x14; do
  p="$w/$t-$b-$cfg"; mkdir "$p"
  "${ARM_PREFIX}as" --defsym "T32=$t" --defsym "WRAM=0" --defsym "REFILL=$b" --defsym "CFG=$cfg" "$here/boot.s" -o "$p/boot.o"
  "${ARM_PREFIX}ld" -T "$layout" "$p/boot.o" -o "$p/cart.elf"
  "${ARM_PREFIX}objcopy" -O binary "$p/cart.elf" "$p/cart.gba"
  node "$repo/tools/recompiler.js" "$p/cart.gba" 4096 --java-dir "$p/gen" --profile "$repo/tools/profile-empty.json" --no-cartridge --audit "$p/audit.json" >"$p/recompiler.log"
  rm "$p/cart.gba" "$p/cart.elf"
  "${JAVAC:-javac}" --release 8 -d "$p/classes" "$p/gen/"*.java "$repo/java/src/com/gba2apk/game/"*.java "$here/FetchProbe.java"
  ticks=$("${JAVA:-java}" -Xmx128m -cp "$p/classes" com.gba2apk.game.FetchProbe)
  printf '%s,0,%s,%s,%s\n' "$t" "$b" "$cfg" "$ticks"
 done
done; done

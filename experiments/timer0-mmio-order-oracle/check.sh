#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
: "${ARM_PREFIX:?absolute arm-none-eabi- tool prefix}" "${MGBA_CORE:?path to trusted mGBA 0.10.5 libretro core}"
w=$(mktemp -d)
trap 'rm -rf "$w"' EXIT
layout="$here/../compiler-holdout-memmove/layout.ld"
for thumb in 0 1; do for split in 0 1; do for overflow in 0 1; do
 p="$w/$thumb-$split-$overflow"; mkdir "$p"
 "${ARM_PREFIX}as" --defsym "T32=$thumb" --defsym "SPLIT=$split" --defsym "OVERFLOW=$overflow" "$here/boot.s" -o "$p/boot.o"
 "${ARM_PREFIX}ld" -T "$layout" "$p/boot.o" -o "$p/cart.elf"
 "${ARM_PREFIX}objcopy" -O binary "$p/cart.elf" "$p/cart.gba"
 echo "thumb=$thumb split=$split overflow=$overflow"
 printf 'mGBA: '
 python3 "$here/reference.py" "$MGBA_CORE" "$p/cart.gba" "$thumb" "$split" "$overflow"
 node "$repo/tools/recompiler.js" "$p/cart.gba" 4096 --java-dir "$p/gen" --profile "$repo/tools/profile-empty.json" --no-cartridge --audit "$p/audit.json" >"$p/compile.log"
 if [[ $split$overflow == 00 ]]; then
  # Diagnostic only: show nominal generated dispatch totals before comparing
  # them with the independently measured timer prefixes.
  grep -hE "^case .*: f[0-9]+\(g\); return [0-9]+;" "$p/gen"/JavaBlock*.java
 fi
 rm "$p/cart.gba" "$p/cart.elf"
 "${JAVAC:-javac}" --release 8 -d "$p/classes" "$p/gen/"*.java "$repo/java/src/com/gba2apk/game/"*.java "$here/TimerProbe.java" "$here/PrefixAccountingProbe.java"
 printf 'Java: '
 "${JAVA:-java}" -Xmx128m -cp "$p/classes" com.gba2apk.game.TimerProbe
 if [[ $thumb$split$overflow == 000 ]]; then
  "${JAVA:-java}" -Xmx128m -cp "$p/classes" com.gba2apk.game.PrefixAccountingProbe
 fi
done; done; done

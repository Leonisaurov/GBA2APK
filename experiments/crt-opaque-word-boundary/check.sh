#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$here/check.js"
"${arm}as" "$here/opaque.s" -o "$d/test.o"
"${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
"${arm}objcopy" -O binary "$d/test.elf" "$d/test.gba"
loop=$("${arm}nm" "$d/test.elf" | awk '$3=="copy_loop" {print $1}')
payload=$("${arm}nm" "$d/test.elf" | awk '$3=="payload" {print $1}')
node "$root/tools/recompiler.js" "$d/test.gba" 120 --java-dir "$d/generated" --profile "$root/tools/profile-empty.json"
"${j}javac" --release 8 -d "$d/classes" "$d/generated/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/ObserveOpaque.java"
timeout 15s "${j}java" -Xmx128m -XX:ActiveProcessorCount=1 -cp "$d/classes" com.gba2apk.game.ObserveOpaque "$d/test.gba" "$loop" "$payload"

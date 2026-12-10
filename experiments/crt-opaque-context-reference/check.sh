#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${arm}as" "$here/context.s" -o "$d/test.o"
"${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
"${arm}objcopy" -O binary "$d/test.elf" "$d/test.gba"
"${arm}nm" -a "$d/test.elf" >"$d/symbols"
node "$here/check.js" "$d/test.gba" "$d/symbols"
node "$root/tools/recompiler.js" "$d/test.gba" 120 --java-dir "$d/generated" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/test.gba"
"${j}javac" --release 8 -d "$d/classes" "$d/generated/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/OpaqueCtxProbe.java"
timeout 15s "${j}java" -Xmx128m -XX:ActiveProcessorCount=1 -cp "$d/classes" com.gba2apk.game.OpaqueCtxProbe

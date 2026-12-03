#!/usr/bin/env bash
set -Eeuo pipefail
here="$(cd "$(dirname "$0")"&&pwd)"; root="$(cd "$here/../.."&&pwd)"
d="$(mktemp -d)"; trap 'rm -rf -- "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-};j=${JAVA_HOME:+$JAVA_HOME/bin/}
"${a}as" "$here/fixture.s" -o "$d/fixture.o"
"${a}ld" -T "$here/fixture.ld" "$d/fixture.o" -o "$d/fixture.elf"
"${a}objcopy" -O binary "$d/fixture.elf" "$d/fixture.gba"
timeout 15 node "$root/tools/recompiler.js" "$d/fixture.gba" 128 --profile "$root/tools/profile-empty.json" --no-cartridge --java-dir "$d/gen"
rm "$d/fixture.gba"
timeout 20 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/InventoryProbe.java"
timeout 15 "${j}java" -XX:ActiveProcessorCount=1 -Xmx256m -cp "$d/classes" com.gba2apk.game.InventoryProbe

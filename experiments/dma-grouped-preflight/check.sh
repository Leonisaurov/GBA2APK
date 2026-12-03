#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
d=$(mktemp -d "$1/affine-visible-entry.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${arm}as" "$self/../affine-hblank-mmio-shape/guest.s" -o "$d/in.o"
"${arm}ld" -Ttext 0x08000000 "$d/in.o" -o "$d/in.elf"
"${arm}objcopy" -O binary "$d/in.elf" "$d/in.gba"
timeout 25s node "$root/tools/recompiler.js" "$d/in.gba" 80 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/in.gba"
rt="$root/java/src/com/gba2apk/game"; src=()
for f in "$rt/"*.java; do [[ ${f##*/} == Game.java || ${f##*/} == TimedDma.java ]] || src+=("$f"); done
node "$self/overlay.js" "$rt/Game.java" "$rt/TimedDma.java" "$d"
timeout 40s "${j}javac" --release 8 -d "$d/cls" "$d/gen/"*.java "${src[@]}" "$d/Game.java" "$d/TimedDma.java" "$self/Probe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -Xmx256m -cp "$d/cls" com.gba2apk.game.Probe

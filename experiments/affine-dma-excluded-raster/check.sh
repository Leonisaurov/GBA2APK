#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo "$0 MGBA_CORE SCRATCH_DIRECTORY" >&2; exit 2; }
printf "%s  %s\n" 1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f "$1" | sha256sum -c -
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
d=$(mktemp -d "$2/affine-excluded-raster.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${arm}as" -mcpu=arm7tdmi --defsym AFFINE=1 --defsym BITMAP=0 --defsym MOSAIC_FLAG=1 \
  "$root/tools/tests/bg-horizontal-mosaic/fixture.s" -o "$d/in.o"
"${arm}objcopy" -O binary "$d/in.o" "$d/in.gba"
timeout 25s node "$root/tools/recompiler.js" "$d/in.gba" 60 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
rt="$root/java/src/com/gba2apk/game"; src=()
for f in "$rt/"*.java; do [[ ${f##*/} == Game.java ]] || src+=("$f"); done
node "$self/../affine-visible-entry/overlay.js" "$rt/Game.java" "$d/stage.java"
node "$self/../affine-hblank-mmio-shape/overlay.js" "$d/stage.java" "$d/Game.java"
timeout 40s "${j}javac" --release 8 -d "$d/cls" "$d/gen/"*.java "${src[@]}" "$d/Game.java" \
 "$self/../affine-hblank-mmio-shape/Shape.java" "$self/Probe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -Xmx256m -cp "$d/cls" com.gba2apk.game.Probe "$d"
timeout 15s python3 "$root/tools/tests/compare_mgba.py" "$1" "$d/in.gba" "$d/f2.ppm" --frames 3 --rgb5
timeout 15s python3 "$root/tools/tests/compare_mgba.py" "$1" "$d/in.gba" "$d/f4.ppm" --frames 4 --rgb5

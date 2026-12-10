#!/usr/bin/env bash
# Known failing diagnostic for GPU vertical mosaic; no Android or commercial ROM.
set -Eeuo pipefail
umask 077
[[ $# == 1 ]] || { echo "usage: $0 trusted-mGBA-libretro-0.10.5.so" >&2; exit 2; }
core=$(realpath -e -- "$1")
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/affine-obj-vmosaic.js" "$d"
for source in "$d"/*.gba; do
    mode=${source##*/}; mode=${mode%.gba}
    node "$root/tools/recompiler.js" "$d/$mode.gba" 120 --java-dir "$d/$mode-src" \
        --profile "$root/tools/profile-empty.json" --no-cartridge >"$d/$mode-build.log" 2>&1 || {
        cat "$d/$mode-build.log" >&2; exit 1;
    }
    rm -- "$d/$mode.gba"
    "${j}javac" --release 8 -d "$d/$mode-classes" "$d/$mode-src/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root"/java/tests/{Headless,AffineObjVerticalMosaicProbe}.java
    "${j}java" -cp "$d/$mode-classes" com.gba2apk.game.AffineObjVerticalMosaicProbe "$d/$mode.ppm"
done
node "$root/tools/tests/affine-obj-vmosaic.js" "$d"
python3 -B "$root/tools/tests/compare_affine_obj_vmosaic.py" "$core" "$d"

#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 4 ]] || { echo "$0 MGBA_CORE BGX_ROM AUTHOR_EXPECTED_PNG SCRATCH_DIR" >&2; exit 2; }
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
core=$1; rom=$2; image=$3
printf '%s  %s\n' 1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f "$core" \
  4c27a5091974980b73128bbe5ba86c99ab6779b649352e5973363e0b17dcf304 "$rom" \
  6e0af7654f9b8f51c499bf762091176ad4b198287aed15a96962ca1a5a9dcb43 "$image" | sha256sum -c -
d=$(mktemp -d "$4/bgx-holdout.XXXXXX"); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
timeout 25s node "$root/tools/recompiler.js" "$rom" 1500 --typed-crt --no-cartridge \
    --profile "$root/tools/profile-empty.json" --java-dir "$d/gen"
timeout 40s "${j}javac" --release 8 -d "$d/cls" "$d/gen/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/Headless.java"
: >"$d/empty"
GBA2APK_REQUIRE_DETACHED=1 GBA2APK_CAPTURE_DIR="$d/j" GBA2APK_CAPTURE_FROM=12 GBA2APK_CAPTURE_INTERVAL=12 \
    timeout 15s "${j}java" -Xmx256m -cp "$d/cls:$d/gen" com.gba2apk.game.Headless "$d/empty" --raw 12 >"$d/run"
grep -qx 'GBA2APK_DETACHED_COMPLETE frames=12' "$d/run"
timeout 15s python3 "$root/tools/tests/compare_mgba.py" "$core" "$rom" "$d/j/frame-0012.ppm" --frames 12 --rgb5
python3 "$self/geometry.py" "$image" "$d/j/frame-0012.ppm"

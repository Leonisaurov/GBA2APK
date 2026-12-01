#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
base="$root/java/src/com/gba2apk/game"
"${j}javac" --release 8 -d "$d" "$base/AffineLineLatch.java" "$root/java/experiments/com/gba2apk/game/VisibleAffineTimeline.java" \
    "$root/java/tests/VisibleAffineCpuProbe.java"
"${j}java" -cp "$d" com.gba2apk.game.VisibleAffineCpuProbe

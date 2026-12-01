#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/menu-option-rows.js" "$d"
for dir in "$d"/0 "$d"/308; do
    "${j}javac" --release 8 -d "$dir" "$dir/MenuOptionsProbe.java"
    "${j}java" -cp "$dir" MenuOptionsProbe
    "${j}javac" --release 8 -d "$dir" "$dir/NativeMenuText.java" "$dir/MenuPaletteProbe.java"
    "${j}java" -cp "$dir" com.gba2apk.game.MenuPaletteProbe
done

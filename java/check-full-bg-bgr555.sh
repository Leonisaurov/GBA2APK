#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
for x in packed-tile-pair-copy bgr555-partial-palette; do node "$root/tools/tests/$x.js" "$d"; done
for id in 0 1; do
    node "$root/tools/recompiler.js" "$d/bg-palette-$id.gba" 140 --java-dir "$d/g-$id" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "${compiler[@]}" -d "$d/c-$id" "$d/g-$id/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/PartialBgr555Probe.java" "$root/java/tests/FullBgBgr555Probe.java"
    read -r -a bits < "$d/bg-palette-$id.expect"
    "${j}java" -cp "$d/c-$id" com.gba2apk.game.FullBgBgr555Probe "${bits[@]}"
done
echo 'PASS two detached BG slots, full 512-cell PRAM canaries, writeback and rejected raw palette read'

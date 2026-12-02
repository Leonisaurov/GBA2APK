#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
node "$root/tools/tests/relative-thumb-base-shared.js" "$d"
for scale in 0 1;do
    node "$root/tools/recompiler.js" "$d/relative-$scale.gba" 48 --java-dir "$d/g-$scale" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    rm "$d/relative-$scale.gba"
    "${compiler[@]}" -d "$d/c-$scale" "$d/g-$scale/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/RelativeThumbBaseSharedProbe.java"
    read -r -a args < "$d/relative-$scale.expect"
    "${j}java" -cp "$d/c-$scale" com.gba2apk.game.RelativeThumbBaseSharedProbe "${args[@]}"
    echo "PASS relative Thumb shared cases and live table-base guards: scale=$scale"
done

#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for x in packed-tile-pair-copy bgr555-partial-palette; do node "$root/tools/tests/$x.js" "$d"; done
mkdir "$d/staged" "$d/pals"
mv "$d"/partial-palette-*.gba "$d/pals"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/pals" "$d/parity" --discard-verified-node
for id in 0 1; do
    read -r -a bits <"$d/partial-palette-$id.expect"
    for mode in attached detached;do
        opts=();rom="$d/partial-palette-$id.ref"
        if [[ $mode == detached ]];then opts+=(--no-cartridge --typed-crt);rom="$d/pals/partial-palette-$id.gba";fi
        node "$root/tools/recompiler.js" "$rom" 200 --java-dir "$d/g-$id-$mode" --profile "$root/tools/profile-empty.json" "${opts[@]}"
        "${j}javac" --release 8 -d "$d/c-$id-$mode" "$d/g-$id-$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PartialBgr555Probe.java"
        "${j}java" -cp "$d/c-$id-$mode" com.gba2apk.game.PartialBgr555Probe "$rom" "${bits[@]}" >"$d/$id-$mode.txt"
    done
    diff -u "$d/$id-attached.txt" "$d/$id-detached.txt"
    echo "PASS $id both original palette slices, strict owner and existing relocated tile path"
done

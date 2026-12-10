#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for x in inline-allocated-ascii reused-inline-ascii wrapped-marker-copy; do node "$root/tools/tests/$x.js" "$d"; done
mkdir "$d/staged" "$d/marked"
mv "$d"/wrapped-marker-*.gba "$d/marked"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/marked" "$d/parity" --discard-verified-node
for id in 0 1; do
    read -r -a bits <"$d/wrapped-marker-$id.expect"
    for mode in attached detached;do
        opts=();rom="$d/wrapped-marker-$id.ref"
        if [[ $mode == detached ]];then opts+=(--no-cartridge --typed-crt);rom="$d/marked/wrapped-marker-$id.gba";fi
        node "$root/tools/recompiler.js" "$rom" 200 --java-dir "$d/g-$id-$mode" --profile "$root/tools/profile-empty.json" "${opts[@]}"
        "${j}javac" --release 8 -d "$d/c-$id-$mode" "$d/g-$id-$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/WrappedMarkerCopyProbe.java"
        "${j}java" -cp "$d/c-$id-$mode" com.gba2apk.game.WrappedMarkerCopyProbe "$rom" "${bits[@]}" >"$d/$id-$mode.txt"
    done
    diff -u "$d/$id-attached.txt" "$d/$id-detached.txt"
    echo "PASS $id both marker and decimal copies share relocated loads without masking either"
done

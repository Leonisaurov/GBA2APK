#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for x in inline-allocated-ascii reused-inline-ascii retained-inline-ascii; do node "$root/tools/tests/$x.js" "$d"; done
mkdir "$d/staged" "$d/retained"
mv "$d"/retained-ascii-*.gba "$d/retained"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/retained" "$d/parity" --discard-verified-node
for id in 0 1; do
    rom="$d/retained/retained-ascii-$id.gba"
    read -r -a bits <"$d/retained-ascii-$id.expect"
    for mode in attached detached; do
        opts=();if [[ $mode == detached ]];then opts+=(--no-cartridge);fi
        node "$root/tools/recompiler.js" "$rom" 240 --java-dir "$d/g-$id-$mode" --profile "$root/tools/profile-empty.json" "${opts[@]}"
        "${j}javac" --release 8 -d "$d/c-$id-$mode" "$d/g-$id-$mode/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/RetainedInlineAsciiProbe.java"
        "${j}java" -cp "$d/c-$id-$mode" com.gba2apk.game.RetainedInlineAsciiProbe "$rom" "${bits[@]}" >"$d/$id-$mode.txt"
    done
    diff -u "$d/$id-attached.txt" "$d/$id-detached.txt"
    echo "PASS $id original/detached retained marker, CPSR and writeback match"
done

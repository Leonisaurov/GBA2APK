#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/inline-allocated-ascii.js" "$d"
node "$root/tools/tests/reused-inline-ascii.js" "$d"
mkdir "$d/staged" "$d/ascii"
mv "$d"/reused-ascii-*.gba "$d/ascii"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/ascii" "$d/parity" --discard-verified-node
for id in 0 1 reject; do
    rom="$d/ascii/reused-ascii-$id.gba"
    read -r -a expect <"$d/reused-ascii-$id.expect"
    modes=(attached detached);if [[ $id == reject ]];then modes=(detached);fi
    for mode in "${modes[@]}"; do
        opts=();if [[ $mode == detached ]];then opts+=(--no-cartridge);fi
        node "$root/tools/recompiler.js" "$rom" 240 --java-dir "$d/g-$id-$mode" \
            --profile "$root/tools/profile-empty.json" --audit "$d/$id-$mode.json" "${opts[@]}"
        count=1;if [[ $mode == attached || $id == reject ]];then count=0;fi
        node -e 'const a=require(process.argv[1]);if(a.coverage.typedModels.text.inlineAllocatedAsciiCopies!==Number(process.argv[2]))process.exit(1)' "$d/$id-$mode.json" "$count"
        "${j}javac" --release 8 -d "$d/c-$id-$mode" "$d/g-$id-$mode/"*.java \
            "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ReusedInlineAsciiProbe.java"
        "${j}java" -cp "$d/c-$id-$mode" com.gba2apk.game.ReusedInlineAsciiProbe "$rom" "${expect[@]}" >"$d/$id-$mode.txt"
    done
    if [[ $id == reject ]];then cat "$d/$id-detached.txt";else
        diff -u "$d/$id-attached.txt" "$d/$id-detached.txt"
        echo "PASS $id original/detached matched both source registers, flags, NUL and field writeback"
    fi
done

#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/gbfs-archive-lookup.js" "$d"
node "$root/tools/tests/gbfs-member-lookup.js" "$d"
node "$root/tools/tests/gbfs-effect-catalog.js" "$d"
node "$root/tools/tests/gbfs-catalog-lists.js" "$d"
mkdir "$d/staged" "$d/lists"
mv "$d"/gbfs-lists-*.gba "$d/lists"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/lists" "$d/parity" --discard-verified-node
for id in odd even; do
    rom="$d/lists/gbfs-lists-$id.gba"
    read -r -a expect <"$d/gbfs-lists-$id.expect"
    for mode in attached detached; do
        opts=()
        if [[ $mode == detached ]]; then opts+=(--no-cartridge); fi
        node "$root/tools/recompiler.js" "$rom" 240 --java-dir "$d/g-$id-$mode" \
            --profile "$root/tools/profile-empty.json" "${opts[@]}"
        "${j}javac" --release 8 -d "$d/c-$id-$mode" "$d/g-$id-$mode/"*.java \
            "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/GbfsCatalogListsProbe.java"
        "${j}java" -cp "$d/c-$id-$mode" com.gba2apk.game.GbfsCatalogListsProbe "$rom" "${expect[@]}" >"$d/$id-$mode.txt"
    done
    diff -u "$d/$id-attached.txt" "$d/$id-detached.txt"
    echo "PASS $id original/detached catalog copies match including CPSR, source positions and bounded failures"
done

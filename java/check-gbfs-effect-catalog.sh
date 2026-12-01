#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/gbfs-archive-lookup.js" "$d"
node "$root/tools/tests/gbfs-member-lookup.js" "$d"
node "$root/tools/tests/gbfs-effect-catalog.js" "$d"
mkdir "$d/staged" "$d/effects"
mv "$d"/gbfs-effect-*.gba "$d/effects"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/effects" "$d/parity" --discard-verified-node
for id in one two reject; do
    node "$root/tools/recompiler.js" "$d/effects/gbfs-effect-$id.gba" 240 --java-dir "$d/g-$id" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$id.json"
    if [[ $id == reject ]];then count=0;else count=1;fi
    node -e 'const a=require(process.argv[1]);if(a.coverage.typedModels.startupAndMemory.gbfsEffectCatalogs!==Number(process.argv[2]))process.exit(1)' "$d/$id.json" "$count"
    "${j}javac" --release 8 -d "$d/c-$id" "$d/g-$id/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/GbfsEffectCatalogProbe.java"
    rm "$d/effects/gbfs-effect-$id.gba";read -r -a expect <"$d/gbfs-effect-$id.expect"
    "${j}java" -cp "$d/c-$id" com.gba2apk.game.GbfsEffectCatalogProbe "${expect[@]}"
done

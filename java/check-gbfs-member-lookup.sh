#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/gbfs-archive-lookup.js" "$d"
node "$root/tools/tests/gbfs-member-lookup.js" "$d"
mkdir "$d/bundle" "$d/member-fixtures"
bash "$root/factory/stage-compiler.sh" "$d/bundle"
for fixture in "$d"/gbfs-member-*.gba;do ln "$fixture" "$d/member-fixtures/";done
node "$root/factory/tests/shim-parity.js" "$d/bundle" "$d/member-fixtures" "$d/parity" --discard-verified-node
rm -r "$d/member-fixtures"
for id in one two reject; do
    node "$root/tools/recompiler.js" "$d/gbfs-member-$id.gba" 240 --java-dir "$d/g-$id" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$id.json"
    if [[ $id == reject ]];then count=0;else count=1;fi
    node -e 'const a=require(process.argv[1]);if(a.coverage.typedModels.startupAndMemory.classicGbfsMemberLookups!==Number(process.argv[2]))process.exit(1)' "$d/$id.json" "$count"
    "${j}javac" --release 8 -d "$d/c-$id" "$d/g-$id/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/GbfsMemberLookupProbe.java"
    rm "$d/gbfs-member-$id.gba";read -r -a expect <"$d/gbfs-member-$id.expect"
    "${j}java" -cp "$d/c-$id" com.gba2apk.game.GbfsMemberLookupProbe "${expect[@]}"
done

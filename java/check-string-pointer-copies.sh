#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/string-pointer-copies.js" "$d"
for variant in 0 1 2 3 4 5;do
    node "$root/tools/recompiler.js" "$d/string-table-$variant.gba" 320 --java-dir "$d/$variant" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$variant.json"
    node -e 'if(require(process.argv[1]).coverage.typedModels.text.stackStringPointerTables!==1)process.exit(1)' "$d/$variant.json"
    "${j}javac" --release 8 -d "$d/$variant/classes" "$d/$variant/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/StringPointerCopiesProbe.java"
    rm "$d/string-table-$variant.gba"
    read -ra expected <"$d/string-table-$variant.expected"
    "${j}java" -cp "$d/$variant/classes" com.gba2apk.game.StringPointerCopiesProbe "${expected[@]}"
done

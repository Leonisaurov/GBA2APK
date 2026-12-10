#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/crt-resource-audit.js" "$d/input.gba"
node "$root/tools/recompiler.js" "$d/input.gba" 120 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --resource-audit "$d/report.json"
"${j}javac" --release 8 -d "$d/classes" "$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/TypedCrtProbe.java"
rm "$d/input.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.TypedCrtProbe
node "$root/tools/tests/crt-zero.js" "$d"
for id in 0 1 2; do
    node "$root/tools/recompiler.js" "$d/crt-zero-$id.gba" 120 --java-dir "$d/zero-$id" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "${j}javac" --release 8 -d "$d/zero-c-$id" "$d/zero-$id/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/CrtZeroProbe.java"
    rm "$d/crt-zero-$id.gba"
    read -r -a args < "$d/crt-zero-$id.expect"
    "${j}java" -cp "$d/zero-c-$id" com.gba2apk.game.CrtZeroProbe "${args[@]}"
done
node "$root/tools/tests/crt-partial.js" "$d"
for id in 0 1; do
    node "$root/tools/recompiler.js" "$d/crt-partial-$id.gba" 120 --java-dir "$d/partial-$id" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/audit-$id.json"
    node - "$d/audit-$id.json" <<'JS'
const a=require(process.argv[2]).coverage.typedModels.startupAndMemory;
if(a.typedCrtRows!==2||a.unclassifiedCrtRows!==1)throw Error("Wrong startup audit counts");
JS
    "${j}javac" --release 8 -d "$d/partial-c-$id" "$d/partial-$id/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/CrtPartialProbe.java"
    rm "$d/crt-partial-$id.gba"
    read -r -a args < "$d/crt-partial-$id.expect"
    "${j}java" -cp "$d/partial-c-$id" com.gba2apk.game.CrtPartialProbe "${args[@]}"
done

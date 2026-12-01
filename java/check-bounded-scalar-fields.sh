#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/bounded-scalar-fields.js" "$d"
for variant in 0 1 2 3;do
    node "$root/tools/recompiler.js" "$d/bounded-scalar-$variant.gba" 70 --java-dir "$d/$variant" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$variant.json"
    node - "$d/$variant.json" "$variant" <<'NODE'
const a=require("node:assert/strict"),b=require(process.argv[2]).boundedScalarFields,t=process.argv[3]==="1";
a.equal(b.armSites,t?0:3);a.equal(b.thumbSites,t?3:0);
NODE
    "${j}javac" --release 8 -d "$d/$variant/classes" "$d/$variant/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BoundedScalarFieldsProbe.java"
    rm "$d/bounded-scalar-$variant.gba"
    read -ra expected <"$d/bounded-scalar-$variant.expected"
    "${j}java" -cp "$d/$variant/classes" com.gba2apk.game.BoundedScalarFieldsProbe "${expected[@]}"
done

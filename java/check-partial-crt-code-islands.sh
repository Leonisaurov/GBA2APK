#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/partial-crt-code-islands.js" "$d"
for n in 0 1;do
    node "$root/tools/recompiler.js" "$d/mixed-$n.gba" 200 --java-dir "$d/g$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/$n.json"
    node - "$d/$n.json" <<'NODE'
const a=require(process.argv[2]),assert=require("node:assert/strict"),[bank]=a.staticRamCode.transfers;
assert.equal(a.coverage.typedModels.startupAndMemory.partiallyTypedCrtRows,1);
assert.equal(bank.partial,true);assert.equal(bank.entries.length,2);
assert.equal(bank.ignoredEntries.length,1);assert.ok(bank.unclassifiedBytes>8192);
NODE
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/PartialCrtCodeIslandsProbe.java"
    rm "$d/mixed-$n.gba";read -ra expected <"$d/mixed-$n.expected"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.PartialCrtCodeIslandsProbe "${expected[@]}"
done

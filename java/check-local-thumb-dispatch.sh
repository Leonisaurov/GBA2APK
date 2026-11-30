#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/local-thumb-dispatch-fixture.js" "$d"
for f in "$d"/*.gba;do
  dir="${f%.gba}"
  node "$root/tools/recompiler.js" "$f" 180 --java-dir "$dir" --profile "$root/tools/profile-empty.json" \
    --no-cartridge --audit "$dir.audit.json"
  node - "$dir.audit.json" <<'NODE'
const assert=require("node:assert/strict"),a=require(process.argv[2]);
assert.equal(a.budgetReached,false);
assert.equal(a.findings.unresolvedIndirect,0);
assert.equal(a.findings.missingStaticEdges,0);
assert.equal(a.completeGameProven,false);
NODE
  "${j}javac" --release 8 -d "$dir/classes" "$dir"/*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/LocalThumbDispatchProbe.java"
  read -ra e < "$dir.expect"
  "${j}java" -cp "$dir/classes" com.gba2apk.game.LocalThumbDispatchProbe "${e[@]}"
done

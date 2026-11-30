#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
node "$root/java/tests/fixture.js" "$d/input.gba"
for budget in 1 100;do
    node "$root/tools/recompiler.js" "$d/input.gba" "$budget" --java-dir "$d/code-$budget" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$budget.json"
done
node - "$d/1.json" "$d/100.json" <<'NODE'
const assert=require("node:assert/strict"),few=require(process.argv[2]),wide=require(process.argv[3]);
assert.equal(few.budgetReached,true);
assert.equal(few.findings.missingStaticEdges,1);
assert.equal(few.findings.unresolvedIndirect,0);
assert.equal(wide.budgetReached,false);
assert.equal(wide.findings.missingStaticEdges,0);
assert.ok(wide.reachableEmittedBlocks>few.reachableEmittedBlocks);
assert.equal(wide.completeGameProven,false);
console.log("PASS presupuesto insuficiente detectado en salto de literal ARM");
NODE

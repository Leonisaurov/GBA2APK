#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/bios-angles.js" "$d"
for variant in arm thumb;do
    node "$root/tools/recompiler.js" "$d/$variant.gba" 9 --java-dir "$d/$variant" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$variant.json"
    node - "$d/$variant.json" "$variant" <<'NODE'
const assert=require("node:assert/strict"),[audit,isa]=process.argv.slice(2);
const report=require(audit),bios=report.coverage.biosCalls;
assert.equal(report.budgetReached,false);
assert.deepEqual(report.codeDiscovery,{erasedTailStart:0x08000304,discardedTailEntrances:1});
assert.equal(bios.emittedSites,2);
for(const [n,name] of [[9,"ArcTan"],[10,"ArcTan2"]]){
    assert.equal(bios.byService[n].javaFallback,name);
    assert.equal(bios.byService[n][isa+"Sites"],1);
    assert.equal(bios.byService[n].entryReachableSites,1);
}
NODE
    "${j}javac" --release 8 -d "$d/$variant/classes" "$d/$variant/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BiosAnglesProbe.java"
    rm "$d/$variant.gba"
    "${j}java" -cp "$d/$variant/classes" com.gba2apk.game.BiosAnglesProbe "$d/vectors" "$variant"
done

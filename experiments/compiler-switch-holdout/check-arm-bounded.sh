#!/usr/bin/env bash
set -Eeuo pipefail
here="$(cd "$(dirname "$0")"&&pwd)"
root="$(cd "$here/../.."&&pwd)"
d="$(mktemp -d)";trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$here/arm-bounded-proof.js" "$d"
for k in 0 1 2 3;do
 # Reserve an explicit LDR entry only for the diagnostic miss probes.
 printf '{"seeds":[],"relocations":[],"observed":[%s]}\n' "$((0x08000110+k*0x20))" > "$d/profile$k.json"
 timeout 15 node "$root/tools/recompiler.js" "$d/arm-switch-$k.gba" 180 --profile "$d/profile$k.json" --no-cartridge --arm-bounded-switch --java-dir "$d/gen$k" --audit "$d/audit$k.json"
 node - "$d/audit$k.json" <<'JS'
const assert=require('node:assert/strict'),q=require(process.argv[2]).armBoundedSwitches;
assert.equal(q.sites.length,1);assert.equal(q.sites[0].emitted,true);assert.equal(q.sites[0].emittedTargets,4);
JS
 rm "$d/arm-switch-$k.gba"
 timeout 25 "${j}javac" --release 8 -d "$d/classes$k" "$d/gen$k/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/ArmBoundedSwitchProbe.java"
 timeout 10 "${j}java" -cp "$d/classes$k" com.gba2apk.game.ArmBoundedSwitchProbe "$k"
done

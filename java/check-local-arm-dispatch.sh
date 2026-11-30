#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/local-arm-dispatch-fixture.js" "$d"
for f in "$d"/*.gba;do
    stem="${f%.gba}"
    node "$root/tools/recompiler.js" "$f" 180 --java-dir "$stem" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --local-arm-dispatch --audit "$stem.audit.json"
    node - "$stem.audit.json" <<'NODE'
const assert=require("node:assert/strict"),r=require(process.argv[2]);
assert.equal(r.findings.missingStaticEdges,0);
if(!/local-[34]/.test(process.argv[2]))assert.equal(r.findings.unresolvedIndirect,0);
NODE
    "${j}javac" --release 8 -d "$stem/classes" "$stem"/*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/LocalArmDispatchProbe.java"
    rm "$f"
    read -ra tests < "$stem.args"
    "${j}java" -cp "$stem/classes" com.gba2apk.game.LocalArmDispatchProbe "${tests[@]}"
done
echo 'PASS 36 destinos ARM/Thumb; tablas agrupadas, huecos y continuaciones verificados'

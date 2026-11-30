#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/record-cursor-fixture.js" "$d"
for f in "$d"/*.gba;do
    stem="${f%.gba}"
    node "$root/tools/recompiler.js" "$f" 180 --java-dir "$stem" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --record-cursors --audit "$stem.audit.json"
    test -r "$stem/NativeRecordCursor.java"
    node - "$stem.audit.json" <<'NODE'
const assert=require("node:assert/strict"),r=require(process.argv[2]);
assert.equal(r.findings.missingStaticEdges,0);
assert.equal(r.findings.unresolvedIndirect,0);
NODE
    "${j}javac" --release 8 -d "$stem/classes" "$stem"/*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/RecordCursorProbe.java"
    rm "$f"
    read -ra expected < "$stem.expect"
    "${j}java" -cp "$stem/classes" com.gba2apk.game.RecordCursorProbe "${expected[@]}"
done
echo 'PASS 195 registros de 3 formatos y lista vacía; 36 variaciones estáticas y 16 estados inválidos rechazados'

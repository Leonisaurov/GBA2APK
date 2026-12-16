#!/usr/bin/env bash
set -Eeuo pipefail
r=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$r/java/tests/fixture.js" "$d/fixture.gba"
node "$r/tools/recompiler.js" "$d/fixture.gba" 100 --java-dir "$d/g" --profile "$r/tools/profile-empty.json" --no-cartridge
if command -v "${j}javac" >/dev/null; then jc=("${j}javac" --release 8); else jc=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
"${jc[@]}" -d "$d/c" "$d/g/"*.java "$r"/java/src/com/gba2apk/game/*.java "$r/java/tests/PrivateIwramDiagnosticsProbe.java"
rm "$d/fixture.gba"
"${j}java" -cp "$d/c" com.gba2apk.game.PrivateIwramDiagnosticsProbe
node "$r/tools/tests/classify-detached-stop.js"
# The learner can match a synthetic RAM receipt while captured stderr is clean.
mkdir "$d/learner"
cp "$r/java/learn-profile.js" "$d/learner/"
node - "$d" <<'NODE'
const fs=require("node:fs");
const d=process.argv[2], bytes=Buffer.alloc(512);
const sample=Buffer.from(Array.from({length:96},(_,n)=>((n*17+67)%251)+1));
sample.copy(bytes,128);
fs.writeFileSync(d+"/learn.gba",bytes);
fs.writeFileSync(d+"/learner/test.sh",`#!/usr/bin/env bash
test "$GBA2APK_PRIVATE_IWRAM_DIAGNOSTICS" = 1 || exit 91
printf '%s\\n' 'bloque sin traducir PC=3000140 modo=Thumb bytesIWRAM=${sample.toString("hex")}' >&2
exit 1
`);
fs.writeFileSync(d+"/seed.json",JSON.stringify({seeds:[],relocations:[]}));
NODE
exitcode=0
node "$d/learner/learn-profile.js" "$d/learn.gba" "$d/seed.json" "$d/inferred.json" 2 1 \
    >"$d/learner.log" 2>&1 || exitcode=$?
test "$exitcode" -eq 1
node - "$d" <<'NODE'
const fs=require("node:fs"),assert=require("node:assert/strict");
const d=process.argv[2],report=JSON.parse(fs.readFileSync(d+"/inferred.json","utf8"));
assert.deepEqual(report.relocations,[{rom:"0x08000080",iwram:"0x03000140",len:"0x00000060",thumb:true}]);
const log=fs.readFileSync(d+"/learner.log","utf8");
assert.match(log,/volcado IWRAM omitido/);
assert.doesNotMatch(log,/bytesIWRAM=/);
assert.ok(!log.includes(fs.readFileSync(d+"/learn.gba").subarray(128,224).toString("hex")));
console.log("PASS learner can infer a bounded synthetic copy without forwarding RAM bytes");
NODE

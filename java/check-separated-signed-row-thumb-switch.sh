#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
node "$root/tools/tests/separated-signed-row-thumb-switch.js" "$d"
for id in 0 1;do
  node --max-old-space-size=256 "$root/tools/recompiler.js" "$d/separated-$id.gba" 120 \
    --java-dir "$d/g" --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/a-$id.json"
  node - "$d/a-$id.json" <<'NODE'
const assert=require("node:assert/strict"),a=require(process.argv[2]).typedThumbSwitchRoutes;
assert.equal(a.sites,1);
assert.equal(a.examples[0].transferEntryUnproved,true);
assert.ok(a.examples[0].targets.every(t=>t.emitted));
NODE
  rm "$d/separated-$id.gba"
  "$j" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
   -d "$d/c" "$d/g/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SeparatedSignedRowThumbSwitchProbe.java"
  read -ra x < "$d/separated-$id.expect"
  "$j" -Xmx128m -XX:ActiveProcessorCount=1 -cp "$d/c" com.gba2apk.game.SeparatedSignedRowThumbSwitchProbe "${x[@]}"
  rm -rf "$d/g" "$d/c"
done

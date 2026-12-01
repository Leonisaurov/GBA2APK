#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/local-thumb-dispatch-fixture.js" "$d"
for f in "$d"/thumb-local-*.gba;do
  dir="${f%.gba}"
  budget=180
  [[ "$f" == *-long-*.gba ]] && budget=480
  node "$root/tools/recompiler.js" "$f" "$budget" --java-dir "$dir" --profile "$root/tools/profile-empty.json" \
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
  "${j}java" -cp "$dir/classes" com.gba2apk.game.LocalThumbDispatchProbe "${e[@]}" > "$dir.detached"
  grep '^PASS ' "$dir.detached"
  # The ROM-backed reference reads the table with the original LDR*.
  # Seed case addresses from the fixture contract, not from the new matcher.
  node - "$dir.reference.json" "${e[@]}" <<'NODE'
const fs=require("node:fs"),[file,rd,first,fallback,...markers]=process.argv.slice(2);
const seeds=markers.map((_,i)=>0x08000001+Number(first)+4*i);
if(Number(fallback))seeds.push(0x08000001+Number(fallback));
fs.writeFileSync(file,JSON.stringify({seeds,relocations:[]})+"\n");
NODE
  ref="$dir/reference"
  node "$root/tools/recompiler.js" "$f" "$budget" --java-dir "$ref" --profile "$dir.reference.json"
  test ! -e "$ref/NativeLocalThumbDispatch.java"
  "${j}javac" --release 8 -d "$ref/classes" "$ref"/*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/LocalThumbDispatchProbe.java"
  "${j}java" -cp "$ref/classes" com.gba2apk.game.LocalThumbDispatchProbe --reference "$f" "${e[@]}" > "$dir.reference"
  diff -u "$dir.reference" <(grep '^TRACE ' "$dir.detached")
  printf 'PASS paridad de PC, CPSR y registros: %s\n' "${dir##*/}"
done

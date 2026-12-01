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
mkdir "$d/many"
node - "$root/tools/local-thumb-dispatch.js" "$d/many" <<'NODE'
const {emit,owner}=require(process.argv[2]),assert=require("node:assert/strict");
const cases=Array.from({length:160},(_,i)=>({rd:i%6,table:0x08100000+64*i,
    targets:[0x08200000+24*i,0x08200010+24*i]}));
assert.equal(owner(31),"B0");assert.equal(owner(32),"B1");assert.equal(owner(159),"B4");
emit(process.argv[3],cases);
NODE
cat > "$d/many/BankProbe.java" <<'JAVA'
package com.gba2apk.game;
final class Game {
    final int[] R=new int[16];
    void unsupported(String problem){throw new IllegalStateException(problem);}
}
final class BankProbe {
    private static void verify(int index,java.util.function.Consumer<Game> take){
        Game g=new Game();int dest=index%6,table=0x08100000+64*index;
        g.R[dest]=table+4;
        take.accept(g);
        if(g.R[dest]!=0x08200010+24*index)throw new AssertionError("switch "+index);
        g.R[dest]=table+8;
        try{take.accept(g);throw new AssertionError("unproved case");}
        catch(IllegalStateException expected){if(g.R[dest]!=table+8)throw new AssertionError("fallback wrote state");}
    }
    public static void main(String[] args){
        verify(31,NativeLocalThumbDispatch.B0::target31);
        verify(32,NativeLocalThumbDispatch.B1::target32);
        verify(127,NativeLocalThumbDispatch.B3::target127);
        verify(128,NativeLocalThumbDispatch.B4::target128);
        verify(159,NativeLocalThumbDispatch.B4::target159);
        System.out.println("PASS 160 independently emitted switch plans and sharded boundary cases");
    }
}
JAVA
"${j}javac" --release 8 -d "$d/many" "$d/many/"*.java
"${j}java" -cp "$d/many" com.gba2apk.game.BankProbe

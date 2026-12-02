#!/usr/bin/env bash
# Static graph categories and runtime evidence answer different questions.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'NODE'
const dir=process.argv[2],fs=require("node:fs");
for(const mode of ["resource","wram","budget","indirect"]){
    const rom=Buffer.alloc(2048),w=(at,n)=>rom.writeUInt32LE(n>>>0,at);
    w(0,0xea00007e);rom[0xb2]=0x96;
    if(mode==="budget"){
        w(0x200,0xea00003e);w(0x300,0xeafffffe);
    }else if(mode==="indirect"){
        w(0x200,0xe5923000);w(0x204,0xe12fff13);
        w(0x300,0xe3a0400b);w(0x304,0xeafffffe);
        w(0x340,0xe3a04016);w(0x344,0xeafffffe);
        // The pointer scan emits both entries but proves neither as a branch edge.
        w(0x500,0x08000300);w(0x504,0x08000340);
    }else{
        w(0x200,mode==="resource"?0xe3a01302:0xe3a01402);
        w(0x204,0xe3811c07);w(0x208,0xe5d10000);w(0x20c,0xeafffffe);
        rom[0x700]=0x3a;
    }
    fs.writeFileSync(dir+"/"+mode+".gba",rom);
}
NODE
for trial in resource wram budget budget-ok indirect; do
    rom="$trial"; cap=32
    if [[ $trial == budget ]];then cap=1;fi
    if [[ $trial == budget-ok ]];then rom=budget;fi
    node "$root/tools/recompiler.js" "$d/$rom.gba" "$cap" --java-dir "$d/g-$trial" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$trial.json"
done
node - "$d" <<'NODE'
const a=require("node:assert/strict"),d=process.argv[2];
for(const mode of ["resource","wram","budget","budget-ok","indirect"]){
    const x=require(d+"/"+mode+".json"),r=x.findings;
    a.equal(x.completeGameProven,false,mode);
    a.equal(x.budgetReached,mode==="budget",mode);
    if(mode==="budget")a.ok(x.examples.budgetTruncatedDirectTargets.some(
        x=>x.from===0x08000200&&x.target===0x08000300),mode);
    for(const k of ["missingStaticEdges","budgetTruncatedDirectTargets","rejectedDecoderTargets",
        "unclassifiedMissingEdges","unresolvedIndirect","unloweredSites"]){
        const expected=Number((mode==="budget"&&(k==="missingStaticEdges"||k==="budgetTruncatedDirectTargets"))||
            (mode==="indirect"&&k==="unresolvedIndirect"));
        a.equal(r[k],expected,mode+" "+k);
    }
}
NODE
# No ROM exists at execution time, even for the fixture with a missing read.
rm "$d/"*.gba
: > "$d/empty"
for trial in resource wram budget budget-ok; do
    "${j}javac" --release 8 -d "$d/c-$trial" "$d/g-$trial/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/Headless.java"
    if GBA2APK_REQUIRE_DETACHED=1 "${j}java" -cp "$d/c-$trial" com.gba2apk.game.Headless \
        "$d/empty" --raw 1 >"$d/$trial.log" 2>&1; then
        status=0
    else
        status=$?
    fi
    case $trial in
        resource) [[ $status != 0 ]] && grep -qF 'lectura de cartucho no traducida: 0x8000700' "$d/$trial.log" ;;
        budget) [[ $status != 0 ]] && grep -qF 'bloque sin traducir PC=8000300 modo=ARM' "$d/$trial.log" ;;
        *) [[ $status == 0 ]] && grep -qFx 'GBA2APK_DETACHED_COMPLETE frames=1' "$d/$trial.log" ;;
    esac || { cat "$d/$trial.log" >&2; exit 1; }
done
echo 'PASS static audit distinguishes direct budget cutoff and dynamic control; zero findings cannot certify runtime resources'

cat > "$d/IndirectAuditProbe.java" <<'JAVA'
package com.gba2apk.game;
final class IndirectAuditProbe {
    private static Game setup(int target) {
        Game g=new Game(new byte[0]);
        g.R[2]=0x02000000;
        g.ww(0x02000000,target);
        return g;
    }
    private static void run(int target,int value) {
        Game g=setup(target);
        g.stepFrame(700000);
        if(g.frames()!=1||g.R[4]!=value)throw new AssertionError("wrong indirect target or result");
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("unexpected cart runtime");
        run(0x08000300,11);
        run(0x08000340,22);
        try {
            setup(0x08000380).stepFrame(700000);
            throw new AssertionError("unemitted target executed");
        } catch(IllegalStateException e) {
            if(!e.getMessage().contains("bloque sin traducir PC=8000380 modo=ARM"))throw e;
        }
    }
}
JAVA
"${j}javac" --release 8 -d "$d/c-indirect" "$d/g-indirect/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$d/IndirectAuditProbe.java"
"${j}java" -cp "$d/c-indirect" com.gba2apk.game.IndirectAuditProbe
echo 'PASS one unresolved indirect graph edge: two emitted runtime destinations execute, one unemitted target rejects'

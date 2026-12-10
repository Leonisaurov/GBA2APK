#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/local-thumb-dispatch-fixture.js" "$d"
node - "$root/tools/local-thumb-dispatch.js" "$d" <<'JS'
const assert=require('node:assert/strict'),fs=require('fs'),api=require(process.argv[2]),dir=process.argv[3];
for(const [id,k] of [[10,'unsigned'],[11,'signed']]){
    const b=fs.readFileSync(dir+'/thumb-local-'+id+'.gba'),p=0x22a,t=p+4,helper=0x380;
    const file=dir+'/thumb-local-'+id+'.expect',e=fs.readFileSync(file,'utf8').trim().split(/\s+/);
    const n=e.length-3,defaultAt=k==='signed'?0x1b0:Number(e[2]);
    const h=(q,w)=>b.writeUInt16LE(w&65535,q);
    b.writeUInt32LE(0x0800021f,0x208);
    h(p-12,0x4610);h(p-10,0x2b00);h(p-8,0xd102); // alternate reaches BL without CMP
    h(p-6,0x2800|(n-1));h(p-4,0xd900);h(p-2,0xe000|(((defaultAt-p-2)/2)&2047));
    h(defaultAt,0x277f);h(defaultAt+2,0xe7fe);
    const body=api.gccHelper(b,helper),proof=api.gccHelperCall(b,p,body);
    assert.ok(proof);
    assert.equal(proof.link,0x0800022f);
    assert.equal(proof.table,0x0800022e);
    assert.equal(proof.values.length,n);
    assert.equal(proof.values.some(x=>x<0),k==='signed');
    for(const [position,opcode] of [
        [p-6,0x2900|(n-1)], [p-4,0xd901], [p-4,0xd800], [p-2,0xd001],
        [p-2,0xe000|(((t-p-2)/2)&2047)], [p+2,b.readUInt16LE(p+2)+1],
        [t,0], [t,(helper-t)/2], [t,(p-6-t)/2],
    ]){
        const bad=Buffer.from(b);bad.writeUInt16LE(opcode&65535,position);
        assert.equal(api.gccHelperCall(bad,p,body),null,`mutation at ${position.toString(16)}`);
    }
    fs.writeFileSync(dir+'/'+k+'.gba',b);
    e[2]=defaultAt;fs.writeFileSync(dir+'/'+k+'.expect',e.join(' ')+'\n');
}
JS
for k in unsigned signed; do
  node "$root/tools/recompiler.js" "$d/$k.gba" 180 --java-dir "$d/$k" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$k.audit.json"
  rm "$d/$k.gba"
  "${j}javac" --release 8 -d "$d/classes-$k" "$d/$k/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/LocalThumbDispatchProbe.java"
  read -ra e < "$d/$k.expect"
  node - "$d/$k.audit.json" "$k" <<'JS'
const a=require(process.argv[2]),assert=require("node:assert/strict");
const signed=process.argv[3]==="signed",expected=signed?3:6;
assert.deepEqual(a.thumbTables.families[`gcc-${signed?"signed":"unsigned"}-halfword`],
    {sites:1,tableSlots:expected,uniqueTargets:expected,emittedTargets:expected});
JS
  "${j}java" -cp "$d/classes-$k" com.gba2apk.game.LocalThumbDispatchProbe "${e[@]}"
done

"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [start,dest,reg,targetOffset] of [[0x440,0x03000680,3,16],[0x682,0x02000906,6,18]]){
    const b=Buffer.alloc(0x1200),h=(off,v)=>b.writeUInt16LE(v,start+off),
        pool=(((start+4)&~3)+28)-start, target=dest+targetOffset;
    const bank={source:ROM+start,dest,bytes:40,entryPoints:[dest|1]};
    h(0,0x4807|(reg<<8));h(2,0x4700|(reg<<3));
    b.writeUInt32LE(target,start+pool);
    b.writeUInt32LE(0xe3a00052,start+targetOffset);
    b.writeUInt32LE(0xe12fff1e,start+targetOffset+4);
    const a=classify(b,bank,true);
    assert.deepEqual(a.findings,[]);
    assert.deepEqual(a.entries,[dest|1,target]);
    assert.deepEqual(a.stateChanges,[dest+2]);
    assert.deepEqual(a.literals,[pool]);
    assert.deepEqual(a.guardedCalls,[{offset:2,reg,target}]);
    for(const [label,mutate,roots] of [
        ["wrong phase",()=>{},[dest+3,dest+2]],
        ["direct entry at BX",()=>{},[dest|1,(dest+2)|1]],
        ["opcode uses different producer",m=>m.writeUInt16LE(0x4700|(((reg+1)&7)<<3),start+2)],
        ["preserve distinction from source image",m=>m.writeUInt32LE(ROM+start+targetOffset,start+pool)],
        ["ARM pointer bit1 must not normalize",m=>m.writeUInt32LE(target+2,start+pool)],
        ["classified literal must not become ARM opcode",m=>m.writeUInt32LE(dest+pool,start+pool)],
        ["outside the bank",m=>m.writeUInt32LE(dest+40+(dest&2),start+pool)],
    ]){
        const m=Buffer.from(b);mutate(m);
        const edit=label==="wrong phase"?{...bank,dest:dest+2,entryPoints:[(dest+2)|1]}:{...bank,entryPoints:roots??bank.entryPoints};
        assert.ok(classify(m,edit).findings.length,label);
    }
}
console.log("PASS two copied Thumb literal veneers and 14 structural negatives");

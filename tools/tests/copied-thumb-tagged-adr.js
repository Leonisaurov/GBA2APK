"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),
    ROM=0x08000000;
for(const [start,dest,reg,tag] of [[0x440,0x03000680,2,1],[0x682,0x02000906,5,3]]){
    // Thumb ADR rounds the PC down; source and actual destination must
    // have identical word phase, even when the Thumb bank begins on +2.
    const rom=Buffer.alloc(0x1200),h=(off,v)=>rom.writeUInt16LE(v,start+off),
        target=(((start+4)&~3)+16+(tag&~1))-start;
    const bank={source:ROM+start,dest,bytes:40,entryPoints:[dest+1]};
    h(0,0xa004|(reg<<8));h(2,0x3000|(reg<<8)|tag);h(4,0x4700|(reg<<3));h(target,0x4770);
    const x=classify(rom,bank,true);
    assert.deepEqual(x.findings,[]);
    assert.deepEqual(x.entries,[dest+1,dest+target+1]);
    assert.deepEqual(x.stateChanges,[],"same-mode BX is not interworking");
    assert(x.instructions.some(i=>i.offset===target&&i.thumb));
    for(const alt of [2,4]){
        const bad=classify(rom,{...bank,entryPoints:[dest+1,dest+alt+1]},true);
        assert(bad.findings.length,"alternative entrance rejected at "+alt);
    }
    for(const [off,op] of [[2,0x3002|(reg<<8)],[2,0x3005|(reg<<8)],[0,0xa0ff|(reg<<8)],
        [0,0xa000|(((reg+1)&7)<<8)],[4,0x4700|(((reg+1)&7)<<3)]]){
        const b=Buffer.from(rom);b.writeUInt16LE(op,start+off);
        assert(classify(b,bank).findings.length,"wrong mode/origin/range rejected");
    }
    assert(classify(rom,{...bank,dest:dest+2,entryPoints:[dest+3]}).findings.length,"word-phase mismatch");
}
console.log("PASS copied tagged ADR/BX in two banks and 16 adversarial paths");

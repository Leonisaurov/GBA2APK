"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [start,dest,mask,tmp] of [[0x440,0x03000680,0x10,1],[0x782,0x02000906,0xa0,3]]){
    const original=Buffer.alloc(0x1000),writer=(b,off,op)=>b.writeUInt16LE(op,start+off),
        save=mask.toString(2).replace(/0/g,"").length,
        bank={source:ROM+start,dest,bytes:18,entryPoints:[dest|1]};
    [0xb500|mask,0x200a,0x9000|(save-1),0xbc00|mask,0xbc00|(1<<tmp),0x4700|(tmp<<3)]
        .forEach((v,i)=>writer(original,i*2,v));
    const valid=classify(original,bank,true);
    assert.deepEqual(valid.findings,[],"adjacent saved register is not saved LR");
    assert.deepEqual(valid.unresolved,[]);
    assert.deepEqual(valid.instructions.map(i=>i.offset),[0,2,4,6,8,10]);

    const same=Buffer.from(original);writer(same,4,0x9000|save);
    const invalid=classify(same,bank,true);
    assert(invalid.findings.includes("BX indirecto sin destino probado"),"direct saved-LR overwrite was accepted");
    assert.deepEqual(invalid.unresolved,[(dest+10)|1]);
    const load=Buffer.from(original);writer(load,4,0x9800|save);
    assert.deepEqual(classify(load,bank).findings,[],"reading LR slot doesn't clobber it");
}
console.log("PASS copied Thumb leaf LR slot: two frame layouts, neighbor stores/loads pass, direct rewrites rejected");

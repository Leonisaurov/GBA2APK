"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [start,dest,site] of [[0x440,0x03000680,0],[0x682,0x02000906,0]]){
    const b=Buffer.alloc(0x1000),h=(at,v)=>b.writeUInt16LE(v,start+at);
    const bank={source:ROM+start,dest,bytes:20,entryPoints:[dest|1]};
    h(site,0x46ff);                // MOV PC,PC observes current +4
    h(site+2,0x46a7);              // if wrongly reached: MOV PC,r4
    h(site+4,0x4770);
    const a=classify(b,bank,true);
    assert.deepEqual(a.findings,[]);
    assert.deepEqual(a.stateChanges,[]);
    assert.deepEqual(a.entries,[dest|1,(dest+site+4)|1]);
    assert.deepEqual(a.instructions.map(i=>i.offset),[site,site+4]);
    const m=Buffer.from(b);m.writeUInt16LE(0x46a7,start+site);
    assert(classify(m,bank).findings.includes("control Thumb indirecto"));
    assert(classify(b,{...bank,bytes:site+4}).findings.includes("destino fuera del banco"));
    assert(classify(b,{...bank,entryPoints:[dest|1,(dest+site+2)|1]}).findings.includes("control Thumb indirecto"));
    const pool=Buffer.from(b),ph=(at,v)=>pool.writeUInt16LE(v,start+at);
    const data=(start+8)&~3,ldrBias=(start+4)&~3;
    ph(0,0x4900|((data-ldrBias)>>2));ph(2,0xe7ff);ph(4,0x46ff);
    ph(6,0x4770);ph(8,0x4770);
    assert(classify(pool,bank).findings.some(x=>x.includes("solapa")||x.includes("incompatibles")),
        "known literal cannot become the branch target");
}
console.log("PASS copied Thumb MOV PC,PC: both word phases and eight strict negatives");

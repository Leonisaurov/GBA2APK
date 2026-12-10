"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [src,dst,reg,cond,subtract] of [[0x440,0x03000900,4,1,false],[0x850,0x02002200,8,0,true]]){
    const b=Buffer.alloc(0x1000),site=subtract?16:0,target=subtract?4:18,
        delta=Math.abs(target+1-site-8),arm=(p,w)=>b.writeUInt32LE(w>>>0,src+p),
        half=(p,w)=>b.writeUInt16LE(w,src+p),producer=(subtract?0xe24f0000:0xe28f0000)|reg<<12|delta,
        bx=(cond<<28)|0x012fff10|reg,
        bank={source:ROM+src,dest:dst,bytes:40,entryPoints:[dst+site]};
    arm(site,producer);arm(site+4,bx);arm(site+8,0xe12fff1e);
    half(target,0x4770);
    const result=classify(b,bank,true);
    assert.deepEqual(result.findings,[]);
    assert.deepEqual(result.stateChanges,[dst+site+4]);
    assert(result.entries.includes((dst+target)|1));
    assert(result.instructions.some(i=>i.offset===site+8&&!i.thumb),"untaken predicate remains");
    const copy=()=>Buffer.from(b);
    for(const op of [producer&0x0fffffff,producer|0x00100000,producer^0x00010000]){
        const m=copy();m.writeUInt32LE(op>>>0,src+site);
        assert(classify(m,bank).findings.includes("BX indirecto sin destino probado"));
    }
    assert(classify(b,{...bank,entryPoints:[...bank.entryPoints,dst+site+4]}).findings.length);
    const nv=copy();nv.writeUInt32LE((0xf0000000|(bx&0x0fffffff))>>>0,src+site+4);
    assert.deepEqual(classify(nv,bank,true).instructions.map(q=>q.offset),[site,site+4,site+8]);
}
console.log("PASS copied ARM predicated BX: two layouts and eight negative paths; NV preserves fallthrough");

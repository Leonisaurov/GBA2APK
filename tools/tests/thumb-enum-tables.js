"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../thumb-enum-tables");
const ROM=0x08000000;
for(const [bits,reader,writer,table,base,index,out] of [
    [2,0x200,0x350,0x490,2,1,1],[3,0x2a2,0x3c2,0x674,3,6,5]
]){
    const rom=Buffer.alloc(0x800),count=1<<bits,data=Array.from({length:count},(_,i)=>(i+1)%count);
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    data.forEach((x,i)=>w(table+4*i,x));
    const cmp=0x4280|out,store=0x6140|(7<<3)|out;
    for(const [at,end] of [[reader,cmp],[writer,store]]){
        const pool=(at+24)&~3,lit=at+6;
        h(at,0x1c00|(4<<3)|index);
        h(at+2,((32-bits)<<6)|(index<<3)|index);
        h(at+4,0x0800|((30-bits)<<6)|(index<<3)|index);
        h(lit,0x4800|(base<<8)|((pool-((lit+4)&~3))/4));w(pool,ROM+table);
        h(at+8,0x5800|(index<<6)|(base<<3)|out);
        h(at+10,end);h(at+12,0xd102);
    }
    const proof=prepare(rom);
    assert.deepEqual([...proof.tables],[[ROM+table,data]]);
    assert.deepEqual([...proof.sites.keys()],[ROM+reader+8,ROM+writer+8]);
    assert.match(proof.sites.get(ROM+reader+8),new RegExp(`R\\[${index}\\]==${4*(count-1)}`));
    for(const mutate of [
        r=>r.writeUInt16LE(0x4280,writer+10),
        r=>r.writeUInt16LE(0x46c0,reader+12),
        r=>r.writeUInt16LE(0x0800|((31-bits)<<6)|(index<<3)|index,writer+4),
        r=>r.writeUInt32LE(count,table+4),
        r=>r.writeUInt32LE(ROM+table+2,(reader+24)&~3),
    ]){
        const bad=Buffer.from(rom);mutate(bad);assert.equal(prepare(bad).sites.size,0);
    }
}
console.log("PASS relocated bounded enum tables with independent compare and store, and rejecting mutations");
